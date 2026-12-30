import { z } from 'zod'
import { checkoutSchema, type Target } from '@repoperch/contracts'
import { createBrowser } from './browse.ts'
import { createHandles } from './handles.ts'
import { createInspection } from './inspect.ts'
import { missing, ReadError, removed, filesystemIssue, withFilesystemErrors } from './errors.ts'
import { samePath } from './paths.ts'
import { readState, writeState } from './state.ts'
import type { Repository, RepositoryAccess, Volumes } from './types.ts'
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

export async function createDiscovery(
  server: RepositoryAccess,
  stateDirectory: string,
  hostId: string,
  volumes: Volumes,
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

  const handles = createHandles(volumes)
  const { locations, browse } = createBrowser(volumes, registrations, handles)
  const { inspect, inspectWithWorktrees } = createInspection(
    server,
    volumes,
    handles,
    maxRegistrations,
  )
  let mutation = Promise.resolve()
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
