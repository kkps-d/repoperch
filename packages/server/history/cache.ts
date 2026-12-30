import type { Change } from '@repoperch/contracts'
import type { Pair } from '../changes/status.ts'
import { hash, ReadError, type Git, type Repository } from '../git/index.ts'
import { pathLabel } from '../git/raw-changes.ts'
import { loadOrder, createTraversal, traversalRefs, type Traversal } from './traversal.ts'
const MiB = 1024 * 1024
const idle = 5 * 60 * 1000
export const cursorExpired = () =>
  new ReadError(410, 'CURSOR_EXPIRED', 'Refresh history to continue.')
export type ChangeList = {
  traversal: Traversal
  key: string
  items: Change[]
  pairs: Map<string, Pair>
  rawPaths: Map<string, { path: Buffer; previous?: Buffer }>
}
export function createHistoryCache(git: Git) {
  const traversals = new Map<string, Traversal>()
  let storedRows = 0
  let storedBytes = 0
  const cursors = new Map<string, Traversal>()
  const comparisons = new Map<
    string,
    {
      traversal: Traversal
      pair: Pair
      working?: { snapshot: string; from: string }
    }
  >()
  const paths = new Map<string, { target: string; path: Buffer }>()
  let pathBytes = 0
  const changeLists = new Map<string, ChangeList>()

  function discard(traversal: Traversal) {
    traversals.delete(traversal.generation)
    storedRows -= traversal.order.length
    storedBytes -= traversal.orderBytes
    for (const id of traversal.cursors.keys()) cursors.delete(id)
    for (const id of traversal.comparisons) comparisons.delete(id)
    for (const [key, list] of changeLists) {
      if (list.traversal === traversal) changeLists.delete(key)
    }
  }

  function removeIdle() {
    for (const traversal of traversals.values()) {
      if (Date.now() - traversal.updated > idle) discard(traversal)
    }
  }

  function deletePath(id: string, path: Buffer) {
    paths.delete(id)
    pathBytes -= path.length
  }

  function rememberPath(target: string, path: Buffer) {
    const id = hash(target, path)
    const prior = paths.get(id)
    if (prior) deletePath(id, prior.path)
    while (paths.size >= 50000 || pathBytes + path.length > 16 * MiB) {
      const [oldest, entry] = paths.entries().next().value!
      deletePath(oldest, entry.path)
    }
    paths.set(id, { target, path: prior?.path ?? Buffer.from(path) })
    pathBytes += path.length
    return id
  }

  function pathInfo(target: string, path: Buffer, remember = true) {
    const id = (raw: Buffer) => (remember ? rememberPath(target, raw) : hash(target, raw))
    const directoryPathIds: string[] = []
    for (let slash = path.indexOf(47); slash >= 0; slash = path.indexOf(47, slash + 1)) {
      directoryPathIds.push(id(path.subarray(0, slash)))
    }
    return {
      pathId: id(path),
      displayPath: pathLabel(path),
      directoryPathIds,
    }
  }

  function path(repo: Repository, id: string) {
    const target = repo.checkout.target.worktree
    const entry = paths.get(id)
    if (entry?.target !== target) return undefined
    rememberPath(target, entry.path)
    return entry.path
  }

  async function current(
    repo: Repository,
    signal: AbortSignal,
    generation?: string,
    stash?: string,
  ) {
    removeIdle()
    const target = repo.checkout.target.worktree
    if (generation) {
      const traversal = traversals.get(generation)
      if (!traversal || traversal.target !== target) throw cursorExpired()
      traversal.updated = Date.now()
      return traversal
    }

    const refs = await traversalRefs(git, repo, signal, stash)
    let traversal = traversals.get(refs.generation)
    if (!traversal) {
      const output = await loadOrder(git, repo, refs, signal)
      traversal = traversals.get(refs.generation)
      if (!traversal) {
        const loaded = createTraversal(repo, refs, output)
        const { order, orderBytes } = loaded
        while (
          traversals.size >= 12 ||
          storedRows + order.length > 500000 ||
          storedBytes + orderBytes > 96 * MiB
        ) {
          const oldest = [...traversals.values()].reduce((a, b) => (a.updated < b.updated ? a : b))
          discard(oldest)
        }

        traversal = loaded
        traversals.set(traversal.generation, traversal)
        storedRows += order.length
        storedBytes += orderBytes
      }
    }
    traversal.updated = Date.now()
    return traversal
  }

  function assertCurrent(traversal: Traversal) {
    if (traversals.get(traversal.generation) !== traversal) throw cursorExpired()
  }
  function cachedChanges(cacheKey: string) {
    const cached = changeLists.get(cacheKey)
    if (cached) {
      changeLists.delete(cacheKey)
      changeLists.set(cacheKey, cached)
    }
    return cached
  }

  function issue(
    traversal: Traversal,
    items: Change[],
    pairs: Map<string, Pair>,
    rawPaths?: Map<string, { path: Buffer; previous?: Buffer }>,
    working?: { snapshot: string; from: string },
  ) {
    assertCurrent(traversal)
    for (const { comparisonId } of items) {
      const record = rawPaths?.get(comparisonId)
      if (record) {
        pathInfo(traversal.target, record.path)
        if (record.previous) pathInfo(traversal.target, record.previous)
      }
      if (comparisons.has(comparisonId)) continue
      comparisons.set(comparisonId, {
        traversal,
        pair: pairs.get(comparisonId)!,
        working,
      })
      traversal.comparisons.push(comparisonId)
      if (traversal.comparisons.length > 50000) comparisons.delete(traversal.comparisons.shift()!)
    }
  }

  function comparison(repo: Repository, id: string) {
    removeIdle()
    const entry = comparisons.get(id)
    if (!entry || entry.traversal.target !== repo.checkout.target.worktree) return undefined
    entry.traversal.updated = Date.now()
    return {
      generation: entry.traversal.generation,
      nonce: entry.traversal.nonce,
      pair: entry.pair,
      working: entry.working,
    }
  }

  return {
    current,
    assertCurrent,
    removeIdle,
    cursors,
    pathInfo,
    path,
    issue,
    comparison,
    cachedChanges,
    storeChanges(cacheKey: string, list: ChangeList) {
      assertCurrent(list.traversal)
      if (changeLists.size >= 8) changeLists.delete(changeLists.keys().next().value!)
      changeLists.set(cacheKey, list)
    },
    forget(target: string) {
      for (const traversal of traversals.values()) {
        if (traversal.target === target) discard(traversal)
      }
      for (const [id, entry] of paths) if (entry.target === target) deletePath(id, entry.path)
    },
  }
}

export type HistoryCache = ReturnType<typeof createHistoryCache>
