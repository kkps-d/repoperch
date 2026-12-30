import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  checkoutSchema,
  cloneGroupsSchema,
  type Checkout,
  type CloneGroups,
  type CloneMember,
  type Target,
} from '@repoperch/contracts'
import { GatewayError, missing } from '../problems.ts'

export const idleMs = 30 * 60 * 1000
export const sessionMs = 12 * 60 * 60 * 1000
export const pairingMs = 5 * 60 * 1000
export const renewalGraceMs = 10 * 60 * 1000

export function secretDigest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

type Owner = { id: string; username: string; password: string }
type Session = { id: string; userId: string; username: string }
export type Device = {
  id: string
  name: string
  serial: string
  previous_serial: string | null
  previous_until: number | null
  last_contact: number
}
type DeviceClaim = Pick<Device, 'id' | 'name' | 'serial'>

export function openStore(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'gateway.sqlite'))
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  function transaction<T>(operation: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = operation()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  transaction(() => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    if (version === 2) return
    if (version !== 0 && version !== 1) throw new Error('Unsupported gateway database version.')
    if (version === 0)
      db.exec(`
      CREATE TABLE owner (
        single INTEGER PRIMARY KEY CHECK (single = 1),
        id TEXT NOT NULL UNIQUE,
        username TEXT NOT NULL,
        password TEXT NOT NULL
      ) STRICT;
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES owner(id),
        created INTEGER NOT NULL,
        expires INTEGER NOT NULL,
        last_activity INTEGER NOT NULL,
        revoked INTEGER
      ) STRICT;
      CREATE TABLE pairings (
        code TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES owner(id),
        expires INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        serial TEXT NOT NULL,
        previous_serial TEXT,
        previous_until INTEGER,
        last_contact INTEGER NOT NULL,
        revoked INTEGER
      ) STRICT;
      CREATE TABLE registrations (
        host TEXT NOT NULL REFERENCES devices(id),
        repo TEXT NOT NULL,
        worktree TEXT NOT NULL,
        checkout TEXT NOT NULL,
        PRIMARY KEY (host, repo, worktree)
      ) STRICT;
    `)
    db.exec(`
      CREATE TABLE clone_groups (
        owner_id TEXT PRIMARY KEY REFERENCES owner(id),
        state TEXT NOT NULL
      ) STRICT;
      PRAGMA user_version = 2;
    `)
  })
  const owner = () =>
    db.prepare('SELECT id, username, password FROM owner').get() as Owner | undefined
  const active = 's.revoked IS NULL AND s.expires > ? AND s.last_activity > ?'
  const session = db.prepare(`
    SELECT s.id, o.id AS userId, o.username
    FROM sessions AS s JOIN owner AS o ON o.id = s.owner_id WHERE s.id = ? AND ${active}
  `)
  const insertSession = db.prepare(`
    INSERT INTO sessions (id, owner_id, created, expires, last_activity)
    SELECT ?, id, ?, ?, ? FROM owner WHERE id = ? AND password = ?
  `)
  const selectDevice = db.prepare('SELECT * FROM devices WHERE id = ? AND revoked IS NULL')
  const selectRegistration = db.prepare(
    'SELECT checkout FROM registrations WHERE host = ? AND repo = ? AND worktree = ?',
  )
  const writeRegistration = db.prepare(`
    INSERT INTO registrations (host, repo, worktree, checkout) VALUES (?, ?, ?, ?)
    ON CONFLICT (host, repo, worktree) DO UPDATE SET checkout = excluded.checkout
  `)
  const livePairing = db.prepare('SELECT 1 FROM pairings WHERE code = ? AND expires > ?')
  const hasRepo = db.prepare('SELECT 1 FROM registrations WHERE host = ? AND repo = ? LIMIT 1')
  const registeredRepo = ({ host, repo }: CloneMember) => !!hasRepo.get(host, repo)
  const readGroups = db.prepare('SELECT state FROM clone_groups WHERE owner_id = ?')
  const writeGroups = db.prepare(`
    INSERT INTO clone_groups (owner_id, state) VALUES (?, ?)
    ON CONFLICT (owner_id) DO UPDATE SET state = excluded.state
  `)
  function cloneGroups(userId: string): CloneGroups {
    const row = readGroups.get(userId)
    return row
      ? cloneGroupsSchema.parse(JSON.parse(String(row.state)))
      : { revision: 0, groups: [], dismissed: [] }
  }

  function pruneGroups() {
    const userId = owner()?.id
    if (!userId) return
    const state = cloneGroups(userId)
    const groups = state.groups
      .map(({ id, members }) => ({ id, members: members.filter(registeredRepo) }))
      .filter(({ members }) => members.length >= 2)
    const dismissed = state.dismissed.filter((pair) => pair.every(registeredRepo))
    if (
      groups.every((group, index) => group.members.length === state.groups[index].members.length) &&
      groups.length === state.groups.length &&
      dismissed.length === state.dismissed.length
    )
      return
    writeGroups.run(userId, JSON.stringify({ revision: state.revision + 1, groups, dismissed }))
  }

  return {
    close: () => db.close(),
    startup: transaction,
    owner,
    cloneGroups,
    saveCloneGroups(userId: string, input: unknown) {
      const state = cloneGroupsSchema.parse(input)
      return transaction(() => {
        if (cloneGroups(userId).revision !== state.revision)
          throw new GatewayError(
            409,
            'GROUPS_CHANGED',
            'Clone groups changed. Reload and try again.',
          )
        if (
          !state.groups.every(({ members }) => members.every(registeredRepo)) ||
          !state.dismissed.every((pair) => pair.every(registeredRepo))
        )
          throw missing()
        const next = { ...state, revision: state.revision + 1 }
        writeGroups.run(userId, JSON.stringify(next))
        return next
      })
    },
    createOwner(username: string, password: string) {
      return !!db
        .prepare('INSERT OR IGNORE INTO owner VALUES (1, ?, ?, ?)')
        .run(randomUUID(), username, password).changes
    },
    resetPassword(password: string) {
      return transaction(() => {
        if (!db.prepare('UPDATE owner SET password = ?').run(password).changes) return false
        db.prepare('UPDATE sessions SET revoked = ? WHERE revoked IS NULL').run(Date.now())
        db.prepare('DELETE FROM pairings').run()
        return true
      })
    },
    createSession(principal: Owner, id: string, now: number) {
      return transaction(() => {
        db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now)
        return !!insertSession.run(id, now, now + sessionMs, now, principal.id, principal.password)
          .changes
      })
    },
    session(id: string, now = Date.now()) {
      return session.get(id, now, now - idleMs) as Session | undefined
    },
    touch(id: string, now = Date.now()) {
      db.prepare(`UPDATE sessions AS s SET last_activity = ? WHERE s.id = ? AND ${active}`).run(
        now,
        id,
        now,
        now - idleMs,
      )
    },
    revokeSession(id: string) {
      db.prepare('UPDATE sessions SET revoked = ? WHERE id = ?').run(Date.now(), id)
    },
    createPairing(code: string, userId: string, expires: number) {
      return transaction(() => {
        db.prepare('DELETE FROM pairings WHERE expires <= ?').run(Date.now())
        if (Number(db.prepare('SELECT count(*) AS n FROM pairings').get()?.n) >= 20) return false
        db.prepare('INSERT INTO pairings VALUES (?, ?, ?)').run(code, userId, expires)
        return true
      })
    },
    validPairing(code: string) {
      return !!livePairing.get(code, Date.now())
    },
    enroll(code: string, device: DeviceClaim) {
      return transaction(() => {
        const now = Date.now()
        if (
          !db.prepare('DELETE FROM pairings WHERE code = ? AND expires > ?').run(code, now).changes
        )
          return false
        db.prepare('INSERT INTO devices (id, name, serial, last_contact) VALUES (?, ?, ?, ?)').run(
          device.id,
          device.name,
          device.serial,
          now,
        )
        return true
      })
    },
    renew(id: string, previous: string, next: string) {
      return !!db
        .prepare(
          `
        UPDATE devices SET serial = ?, previous_serial = ?, previous_until = ?
        WHERE id = ? AND serial = ? AND revoked IS NULL
      `,
        )
        .run(next, previous, Date.now() + renewalGraceMs, id, previous).changes
    },
    device: (id: string) => selectDevice.get(id) as Device | undefined,
    devices: () =>
      db.prepare('SELECT * FROM devices WHERE revoked IS NULL ORDER BY name, id').all() as Device[],
    contact(id: string) {
      db.prepare('UPDATE devices SET last_contact = ? WHERE id = ? AND revoked IS NULL').run(
        Date.now(),
        id,
      )
    },
    rename(id: string, name: string) {
      db.prepare('UPDATE devices SET name = ? WHERE id = ? AND revoked IS NULL').run(name, id)
    },
    revokeHost(id: string) {
      transaction(() => {
        db.prepare('UPDATE devices SET revoked = ? WHERE id = ?').run(Date.now(), id)
        db.prepare('DELETE FROM registrations WHERE host = ?').run(id)
        pruneGroups()
      })
    },
    registered({ host, repo, worktree }: Target) {
      return !!selectRegistration.get(host, repo, worktree)
    },
    inventory(host: string) {
      return db
        .prepare('SELECT checkout FROM registrations WHERE host = ? ORDER BY repo, worktree')
        .all(host)
        .map((row) => checkoutSchema.parse(JSON.parse(String(row.checkout))))
    },
    register(checkout: Checkout) {
      const { host, repo, worktree } = checkout.target
      writeRegistration.run(host, repo, worktree, JSON.stringify(checkout))
    },
    forget({ host, repo, worktree }: Target) {
      transaction(() => {
        db.prepare('DELETE FROM registrations WHERE host = ? AND repo = ? AND worktree = ?').run(
          host,
          repo,
          worktree,
        )
        if (!hasRepo.get(host, repo)) pruneGroups()
      })
    },
  }
}

export type Store = ReturnType<typeof openStore>
