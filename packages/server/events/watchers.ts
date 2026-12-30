import { lstatSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { InvalidationArea } from '@repoperch/contracts'
import type { Repository } from '@repoperch/discovery'
type Change = (areas?: InvalidationArea[]) => void
const sharedMetadata = /^(?:refs|packed-refs|reftable|config|shallow|info)(?:[\\/]|$)/
const operationMetadata =
  /^(?:MERGE_.+|REBASE_HEAD|rebase-(?:merge|apply)|CHERRY_PICK_HEAD|REVERT_HEAD|sequencer|BISECT_.+)(?:[\\/]|$)/
const workingAreas: InvalidationArea[] = ['paths', 'status']
const refsAreas: InvalidationArea[] = ['refs', 'status']

function watches(change: Change) {
  const watchers = new Map<string, FSWatcher>()
  const failed = new Set<string>()
  function stop(path: string) {
    const watcher = watchers.get(path)
    watchers.delete(path)
    watcher?.close()
  }
  return {
    add(path: string, recursive: boolean, changed: (name: string) => void, optional = false) {
      stop(path)
      failed.delete(path)
      const fail = () => {
        stop(path)
        failed.add(path)
        change()
      }
      try {
        if (!lstatSync(path).isDirectory()) {
          fail()
          return
        }
        const watcher = watch(path, { recursive, persistent: false }, (_, name) =>
          changed(name ?? ''),
        )
        const interrupted = () => {
          if (watchers.get(path) === watcher) fail()
        }
        watcher.on('error', interrupted)
        watcher.on('close', interrupted)
        watchers.set(path, watcher)
      } catch (error) {
        if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT') fail()
      }
    },
    healthy: () => failed.size === 0,
    close() {
      for (const path of watchers.keys()) stop(path)
    },
  }
}

export function sharedWatches(common: string) {
  const targets = new Set<Change>()
  const notify: Change = (areas) => {
    for (const target of targets) target(areas)
  }
  const shared = watches(notify)
  function addTree(name: string) {
    shared.add(join(common, name), true, () => notify(refsAreas), true)
  }
  shared.add(common, false, (name) => {
    if (name === 'refs' || name === 'reftable' || name === 'info') addTree(name)
    if (!name || sharedMetadata.test(name)) notify(refsAreas)
  })
  for (const name of ['refs', 'reftable', 'info']) addTree(name)
  return { targets, shared }
}

function directoryIdentity(path: string) {
  try {
    const info = lstatSync(path, { bigint: true })
    return `${info.dev}:${info.ino}:${info.isDirectory()}`
  } catch {
    return null
  }
}

export function localWatches(repo: Repository, notify: Change) {
  const local = watches(notify)
  const linked = repo.gitDir !== repo.common
  const watchPrivateRefs = () =>
    local.add(join(repo.gitDir, 'refs'), true, () => notify(refsAreas), true)
  if (linked) watchPrivateRefs()
  if (!repo.checkout.bare) {
    const dotGit = join(repo.root, '.git')
    const marker = directoryIdentity(dotGit)
    local.add(repo.root, true, (name) => {
      if (name === '.git') {
        if (linked || directoryIdentity(dotGit) !== marker) notify()
      } else if (!/^\.git[\\/]/.test(name)) notify(workingAreas)
    })
  }
  local.add(repo.gitDir, false, (name) => {
    if (!name) notify()
    else if (name === 'refs' && linked) {
      watchPrivateRefs()
      notify(refsAreas)
    } else if (name === 'index') notify(workingAreas)
    else if (name === 'HEAD' || name === 'config.worktree') notify(['paths', ...refsAreas])
    else if (operationMetadata.test(name)) notify(['status', 'operation'])
  })
  const entries = new Map<string, Map<string, string | null>>()
  for (const path of new Set([repo.root, repo.gitDir, repo.common])) {
    const parent = dirname(path)
    if (parent === path || parent === repo.root || parent === repo.gitDir) continue
    const names = entries.get(parent) ?? new Map<string, string | null>()
    names.set(basename(path), directoryIdentity(path))
    entries.set(parent, names)
  }
  for (const [parent, names] of entries) {
    local.add(parent, false, (name) => {
      if (!name || (names.has(name) && directoryIdentity(join(parent, name)) !== names.get(name)))
        notify()
    })
  }
  return local
}
