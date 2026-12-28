import { randomUUID } from 'node:crypto'
import { opendir, realpath } from 'node:fs/promises'
import { basename, dirname, join, normalize } from 'node:path'
import { z } from 'zod'
import {
  checkoutSchema,
  type AgentRequest,
  type DirectoryEntry,
  type Target,
} from '@forkette/contracts'
import { createGitService } from '../server/index.ts'
import {
  directoryIdentity,
  missing,
  ReadError,
  samePath,
  stat,
  type Repository,
} from '../server/git.ts'
import { localLocations } from './locations.ts'
import { readState, writeState } from './state.ts'

const handleLife = 10 * 60_000
const maxHandles = 16_000
const directoryPage = 125
const maxRegistrations = 1000
const registrationFile = 'registrations.json'
const registrySchema = z
  .array(
    z.strictObject({
      checkout: checkoutSchema,
      root: z.string(),
      gitDir: z.string(),
      common: z.string(),
      identity: z.string(),
    }),
  )
  .max(maxRegistrations)
const gone = () =>
  new ReadError(410, 'CURSOR_EXPIRED', 'Open the folder again to refresh its location.')
const removed = () =>
  new ReadError(409, 'TARGET_MISSING', 'The folder changed. Browse to it again.')
const denied = () => new ReadError(403, 'FORBIDDEN', 'The agent account cannot access this folder.')

type Folder = {
  scope: string
  expiresAt: number
  path: string
  identity: string
}
type Cursor = Folder & { offset: number; hidden: boolean; version: string }

export async function createAgentService(
  stateDirectory: string,
  hostId: string,
  guard: (paths: readonly string[]) => Promise<void> | void,
  volumes = localLocations(),
) {
  const server = await createGitService({
    hostId,
    repositories: [],
    scope: volumes.scope,
    async guard(paths) {
      try {
        await guard(paths)
      } catch (error) {
        if (error instanceof ReadError) throw error
        throw new ReadError(
          403,
          'FORBIDDEN',
          'This checkout requires a read-only agent account or mount.',
        )
      }
    },
  })
  const saved = await readState(stateDirectory, registrationFile, registrySchema)
  const registrations = new Map<string, Repository>()
  for (const repo of saved ?? []) {
    server.registerCheckout(repo)
    registrations.set(repo.checkout.target.worktree, repo)
  }
  const handles = new Map<string, Folder>()
  const cursors = new Map<string, Cursor>()
  let mutation = Promise.resolve()

  function issue<T extends Folder>(map: Map<string, T>, value: Omit<T, 'expiresAt'>) {
    if (map.size >= maxHandles) map.delete(map.keys().next().value!)
    const key = randomUUID()
    map.set(key, { ...value, expiresAt: Date.now() + handleLife } as T)
    return key
  }

  async function location(scope: string, path: string, identity?: string) {
    const handle = issue(handles, {
      scope,
      path,
      identity: identity ?? (await directoryIdentity(path)),
    })
    return { name: basename(path) || path, handle, displayPath: path }
  }

  async function validated(scope: string, handle: string) {
    const folder = handles.get(handle)
    if (!folder || folder.scope !== scope || folder.expiresAt <= Date.now()) throw gone()
    await volumes.scope([folder.path])
    if (
      !samePath(await realpath(folder.path), folder.path) ||
      (await directoryIdentity(folder.path)) !== folder.identity
    )
      throw removed()
    return folder
  }

  async function browse(
    scope: string,
    input: Extract<AgentRequest, { operation: 'browse' }>['input'],
    signal: AbortSignal,
  ) {
    const folder = await validated(scope, input.handle)
    const path = folder.path
    const info = await stat(path)
    if (!info?.isDirectory()) throw removed()
    const version = `${info.mtimeNs}:${info.ctimeNs}`
    const hidden = input.hidden ?? false
    const cursor = input.cursor ? cursors.get(input.cursor) : undefined
    if (
      input.cursor &&
      (!cursor ||
        cursor.scope !== scope ||
        cursor.expiresAt <= Date.now() ||
        cursor.path !== path ||
        cursor.identity !== folder.identity ||
        cursor.hidden !== hidden ||
        cursor.version !== version)
    )
      throw gone()
    const crumbs = [await location(scope, path, folder.identity)]
    for (let parent = dirname(path); parent !== crumbs[0].displayPath; parent = dirname(parent)) {
      if (!(await volumes.allows(parent))) break
      crumbs.unshift(await location(scope, parent))
    }
    const items: DirectoryEntry[] = []
    let seen = 0
    let nextCursor: string | null = null
    const directory = await opendir(path)
    for await (const entry of directory) {
      signal.throwIfAborted()
      if (seen++ < (cursor?.offset ?? 0)) continue
      const name = entry.name
      if (!hidden && name.startsWith('.')) continue
      if (items.length === directoryPage) {
        nextCursor = issue(cursors, {
          ...folder,
          hidden,
          version,
          offset: seen - 1,
        })
        break
      }
      const child = join(path, name)
      if (/[\p{Cc}]/u.test(name)) {
        items.push({
          name: name.replace(/[\p{Cc}]/gu, '�'),
          kind: 'other',
          handle: null,
          candidate: false,
        })
      } else if (entry.isDirectory() && (await volumes.allows(child))) {
        try {
          const identity = await directoryIdentity(child)
          const marker = await stat(join(child, '.git'))
          const candidate = Boolean(
            marker?.isDirectory() ||
            marker?.isFile() ||
            ((await stat(join(child, 'HEAD')))?.isFile() &&
              (await stat(join(child, 'objects')))?.isDirectory()),
          )
          items.push({
            name,
            kind: 'directory',
            handle: issue(handles, { scope, path: child, identity }),
            candidate,
          })
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (code !== 'EACCES' && code !== 'EPERM' && code !== 'TARGET_MISSING') throw error
          items.push({
            name,
            kind: 'directory',
            handle: null,
            candidate: false,
          })
        }
      } else {
        const kind = entry.isSymbolicLink() ? 'link' : entry.isFile() ? 'file' : 'other'
        items.push({ name, kind, handle: null, candidate: false })
      }
    }
    await validated(scope, input.handle)
    const last = crumbs.length - 1
    return {
      location: crumbs[last],
      breadcrumbs: crumbs,
      parent: crumbs[last - 1] ?? null,
      items,
      nextCursor,
    }
  }

  async function inspect(scope: string, handle: string, signal: AbortSignal) {
    const folder = await validated(scope, handle)
    const repo = await server.inspect(folder.path, signal)
    await validated(scope, handle)
    return repo
  }

  async function inspectWithWorktrees(scope: string, handle: string, signal: AbortSignal) {
    const repo = await inspect(scope, handle, signal)
    const output = await server.worktrees(repo, signal)
    const linked = []
    for (const record of output.toString().split('\0\0')) {
      const [field] = record.split('\0')
      if (!field.startsWith('worktree ')) continue
      const path = normalize(field.slice(9))
      if (samePath(path, repo.root) || !(await volumes.allows(path))) continue
      try {
        if (samePath(await realpath(path), path)) linked.push(await location(scope, path))
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (!['ENOENT', 'EACCES', 'EPERM', 'TARGET_MISSING'].includes(code ?? '')) throw error
      }
      if (linked.length >= maxRegistrations) break
    }
    return { checkout: repo.checkout, linked }
  }

  function change<T>(fn: () => Promise<T>) {
    const result = mutation.then(fn)
    mutation = result.then(
      () => {},
      () => {},
    )
    return result
  }

  function add(scope: string, handle: string, signal: AbortSignal) {
    return change(async () => {
      signal.throwIfAborted()
      const repo = await inspect(scope, handle, signal)
      const key = repo.checkout.target.worktree
      const prior = registrations.get(key)
      if (prior?.identity === repo.identity) return prior.checkout
      if (prior && prior.root !== repo.root) throw removed()
      if (!prior && registrations.size >= maxRegistrations)
        throw new ReadError(409, 'BUSY', 'The agent registration limit has been reached.')
      await writeState(stateDirectory, registrationFile, [
        ...[...registrations.values()].filter((saved) => saved !== prior),
        repo,
      ])
      server.registerCheckout(repo)
      registrations.set(key, repo)
      return repo.checkout
    })
  }

  function forget(target: Target, signal: AbortSignal) {
    return change(async () => {
      signal.throwIfAborted()
      const repo = registrations.get(target.worktree)
      if (!repo) {
        if (target.host === hostId) return {}
        throw missing()
      }
      if (target.host !== hostId || repo.checkout.target.repo !== target.repo) throw missing()
      await writeState(
        stateDirectory,
        registrationFile,
        [...registrations.values()].filter((saved) => saved !== repo),
      )
      server.forget(target)
      registrations.delete(target.worktree)
      return {}
    })
  }

  return {
    inventory: () => [...registrations.values()].map((repo) => repo.checkout),
    subscribe: server.subscribe,
    close: () => server.server.close(),
    async dispatch(request: AgentRequest, signal: AbortSignal) {
      const { scope } = request
      try {
        switch (request.operation) {
          case 'read':
            return server.read(request.input, signal)
          case 'roots':
            return {
              status: 200,
              body: {
                items: await Promise.all(
                  (await volumes.roots()).map((path) => location(scope, path)),
                ),
              },
            }
          case 'browse':
            return {
              status: 200,
              body: await browse(scope, request.input, signal),
            }
          case 'inspect':
            return {
              status: 200,
              body: await inspectWithWorktrees(scope, request.input.handle, signal),
            }
          case 'add':
            return {
              status: 200,
              body: await add(scope, request.input.handle, signal),
            }
          case 'forget':
            return {
              status: 200,
              body: await forget(request.input.target, signal),
            }
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') throw removed()
        if (code === 'EACCES' || code === 'EPERM') throw denied()
        throw error
      }
    },
  }
}
