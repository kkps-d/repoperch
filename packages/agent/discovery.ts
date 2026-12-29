import { randomUUID } from 'node:crypto'
import type { Dirent } from 'node:fs'
import { access, constants, opendir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, normalize } from 'node:path'
import { z } from 'zod'
import {
  checkoutSchema,
  type AgentRequest,
  type DirectoryEntry,
  type Target,
} from '@forkette/contracts'
import type { createGitService as gitService } from '../server/index.ts'
import {
  directoryIdentity,
  directoryInfo,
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
const denied = () =>
  new ReadError(403, 'FORBIDDEN', 'The service account cannot access this folder.')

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
  volumes = localLocations(),
) {
  const { createGitService } = await import('../server/index.ts')
  const server = await createGitService({
    hostId,
    repositories: [],
    scope: volumes.scope,
    exactSafeDirectory: true,
  })
  const discovery = await createDiscovery(server, stateDirectory, hostId, volumes)
  return {
    inventory: discovery.inventory,
    subscribe: server.subscribe,
    close: () => server.server.close(),
    async dispatch(request: AgentRequest, signal: AbortSignal) {
      const { scope } = request
      switch (request.operation) {
        case 'read':
          return server.read(request.input, signal, scope)
        case 'roots':
          return { status: 200, body: await discovery.locations(scope) }
        case 'browse':
          return {
            status: 200,
            body: await discovery.browse(scope, request.input, signal),
          }
        case 'inspect':
          return {
            status: 200,
            body: await discovery.inspect(scope, request.input.handle, signal),
          }
        case 'add':
          return {
            status: 200,
            body: await discovery.add(scope, request.input.handle, signal),
          }
        case 'forget':
          return {
            status: 200,
            body: await discovery.forget(request.input.target, signal),
          }
      }
    },
  }
}

function filesystemIssue(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT' || code === 'ENOTDIR') return removed()
  if (code === 'EACCES' || code === 'EPERM') return denied()
  return error
}

function withFilesystemErrors<Args extends unknown[], Result>(
  run: (...args: Args) => Promise<Result>,
) {
  return async (...args: Args) => {
    try {
      return await run(...args)
    } catch (error) {
      throw filesystemIssue(error)
    }
  }
}

export async function createDiscovery(
  server: Pick<
    Awaited<ReturnType<typeof gitService>>,
    'inspect' | 'worktrees' | 'registerCheckout' | 'forget' | 'resolveLinks'
  >,
  stateDirectory: string,
  hostId: string,
  volumes: ReturnType<typeof localLocations>,
  startup?: {
    registryFile: string
    paths: string[]
    addToSaved?: boolean
    onSkipped?: (path: string, error: unknown) => void
  },
) {
  const registryFile = startup?.registryFile ?? 'registrations.json'
  const saved = await readState(stateDirectory, registryFile, registrySchema)
  const registrations = new Map<string, Repository>()
  for (const repo of saved ?? []) {
    if (repo.checkout.target.host !== hostId) throw missing()
    repo.checkout.linked = !samePath(repo.gitDir, repo.common)
    registrations.set(repo.checkout.target.worktree, repo)
  }
  if (startup && (saved === null || startup.addToSaved)) {
    let changed = saved === null
    for (const path of startup.paths) {
      try {
        const repo = await server.inspect(path)
        const key = repo.checkout.target.worktree
        const prior = registrations.get(key)
        if (prior?.identity === repo.identity) continue
        if (prior && !samePath(prior.root, repo.root)) throw removed()
        if (!prior && registrations.size >= maxRegistrations)
          throw new ReadError(409, 'BUSY', 'The registration limit has been reached.')
        registrations.set(key, repo)
        changed = true
      } catch (error) {
        const issue = filesystemIssue(error)
        if (!(issue instanceof ReadError)) throw issue
        startup.onSkipped?.(path, issue)
      }
    }
    if (changed) await writeState(stateDirectory, registryFile, [...registrations.values()])
  }
  for (const repo of registrations.values()) server.registerCheckout(repo)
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

  server.resolveLinks(async (scope, path) => {
    try {
      if (!(await volumes.allows(path)) || !samePath(await realpath(path), path)) return null
      const marker = await stat(join(path, '.git'))
      if (!marker?.isFile() && !marker?.isDirectory() &&
          !((await stat(join(path, 'HEAD')))?.isFile() && (await stat(join(path, 'objects')))?.isDirectory())) return null
      return (await location(scope, path)).handle
    } catch (error) {
      if (filesystemIssue(error) instanceof ReadError) return null
      throw error
    }
  })

  async function locations(scope: string, shortcuts: string[] = []) {
    const paths = (await volumes.roots()).slice(0, 256)
    const items = await Promise.all(paths.map((path) => location(scope, path)))
    async function shortcut(path: string, favorite = false, label?: string) {
      if (paths.length >= 256) return false
      try {
        if (!(await volumes.allows(path))) return false
        if (favorite && !(await stat(path))?.isDirectory()) return false
        const canonical = await realpath(path)
        if (!(await volumes.allows(canonical))) return false
        if (paths.some((existing) => samePath(existing, canonical))) return true
        if (favorite) await access(canonical, constants.R_OK | constants.X_OK)
        const item = await location(scope, canonical)
        items.push(label ? { ...item, name: label } : item)
        paths.push(canonical)
        return true
      } catch (error) {
        if (!(filesystemIssue(error) instanceof ReadError)) throw error
        return false
      }
    }
    const home = homedir()
    if (await shortcut(home, true, 'Home')) {
      for (const name of ['Desktop', 'Downloads', 'Documents']) {
        await shortcut(join(home, name), true)
      }
    }
    for (const repo of registrations.values()) await shortcut(dirname(repo.root))
    for (const path of shortcuts) await shortcut(path)
    return { items }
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

  async function describeEntry(scope: string, path: string, entry: Dirent): Promise<DirectoryEntry> {
    const { name } = entry
    const unavailable = { name, handle: null, candidate: false }
    if (/[\p{Cc}]/u.test(name))
      return { ...unavailable, name: name.replace(/[\p{Cc}]/gu, '�'), kind: 'other' }
    if (entry.isSymbolicLink()) return { ...unavailable, kind: 'link' }
    if (!entry.isDirectory() && !entry.isFile()) return { ...unavailable, kind: 'other' }
    const kind = entry.isFile() ? 'file' : 'directory'
    const child = join(path, name)
    if (!(await volumes.allows(child))) return { ...unavailable, kind }
    try {
      if (kind === 'file') {
        const info = await stat(child)
        if (!info?.isFile()) return { ...unavailable, kind }
        const size = Number(info.size)
        return {
          ...unavailable,
          kind,
          // Page-local selection key. Only folder handles enter the server's handle table.
          handle: randomUUID(),
          modifiedAt: info.mtime.toISOString(),
          size: Number.isSafeInteger(size) ? size : undefined,
        }
      }
      const { identity, mtime } = await directoryInfo(child)
      const marker = await stat(join(child, '.git'))
      const candidate = Boolean(
        marker?.isDirectory() ||
        marker?.isFile() ||
        ((await stat(join(child, 'HEAD')))?.isFile() &&
          (await stat(join(child, 'objects')))?.isDirectory()),
      )
      return {
        name,
        kind,
        modifiedAt: mtime.toISOString(),
        handle: issue(handles, { scope, path: child, identity }),
        candidate,
      }
    } catch (error) {
      if (!(filesystemIssue(error) instanceof ReadError)) throw error
      return { ...unavailable, kind }
    }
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
    for (
      let parent = dirname(path);
      parent !== crumbs[0].displayPath;
      parent = dirname(parent)
    ) {
      if (!(await volumes.allows(parent))) break
      crumbs.unshift(await location(scope, parent))
    }
    const entries: Dirent[] = []
    let seen = 0
    let nextCursor: string | null = null
    const directory = await opendir(path)
    for await (const entry of directory) {
      signal.throwIfAborted()
      if (seen++ < (cursor?.offset ?? 0)) continue
      const name = entry.name
      if (!hidden && name.startsWith('.')) continue
      if (entries.length === directoryPage) {
        nextCursor = issue(cursors, {
          ...folder,
          hidden,
          version,
          offset: seen - 1,
        })
        break
      }
      entries.push(entry)
    }
    const items: DirectoryEntry[] = []
    for (let i = 0; i < entries.length; i += 8) {
      signal.throwIfAborted()
      const batch = entries.slice(i, i + 8)
      const descriptions = await Promise.all(batch.map((entry) => describeEntry(scope, path, entry)))
      items.push(...descriptions)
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
    const { output, branch, remote } = await server.worktrees(repo, signal)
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
    return { checkout: repo.checkout, linked, branch, remote }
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
        throw new ReadError(409, 'BUSY', 'The registration limit has been reached.')
      await writeState(stateDirectory, registryFile, [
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
        registryFile,
        [...registrations.values()].filter((saved) => saved !== repo),
      )
      server.forget(target)
      registrations.delete(target.worktree)
      return {}
    })
  }

  return {
    inventory: () => [...registrations.values()].map((repo) => repo.checkout),
    locations: withFilesystemErrors(locations),
    browse: withFilesystemErrors(browse),
    inspect: withFilesystemErrors(inspectWithWorktrees),
    add: withFilesystemErrors(add),
    forget: withFilesystemErrors(forget),
  }
}
