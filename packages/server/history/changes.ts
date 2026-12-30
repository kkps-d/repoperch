import type { Change } from '@repoperch/contracts'
import {
  hash,
  ReadError,
  unavailable,
  unsupported,
  type Git,
  type Repository,
} from '../git/index.ts'
import { pathLabel, rawChanges, type RawChange } from '../git/raw-changes.ts'
import { blob, kinds, type Pair } from '../changes/status.ts'
import type { Traversal } from './traversal.ts'
import type { ChangeList, HistoryCache } from './cache.ts'
import { commitParents } from './commits.ts'
const MiB = 1024 * 1024
const invalidParent = () => new ReadError(400, 'INVALID_QUERY', 'The selected parent is invalid.')

export function changeReader(
  git: Git,
  { current, pathInfo, cachedChanges, storeChanges }: HistoryCache,
) {
  function fileChange(traversal: Traversal, parentKey: string, record: RawChange, remember = true) {
    return treeChange(
      traversal,
      hash('commit comparison', record.oid, parentKey),
      ['Parent ' + (parentKey || '1'), 'Commit'],
      record,
      remember,
    )
  }

  function treeChange(
    traversal: Traversal,
    key: string,
    [left, right]: readonly [string, string],
    { oldMode, newMode, oldId, newId, kind, path, previous }: RawChange,
    remember = true,
  ) {
    const info = pathInfo(traversal.target, path, remember)
    const comparisonId = hash(traversal.nonce, key, info.pathId)
    const pair = {
      left: blob(left, oldMode, oldId),
      right: blob(right, newMode, newId),
    }
    const change: Change = {
      ...info,
      previousPath: previous ? pathLabel(previous) : undefined,
      previousPathId: previous ? pathInfo(traversal.target, previous, remember).pathId : undefined,
      kind: kinds[kind],
      oldMode: pair.left?.mode ?? null,
      newMode: pair.right?.mode ?? null,
      comparisonId,
    }
    return { change, pair }
  }

  async function changes(
    repo: Repository,
    oid: string,
    generation: string | undefined,
    parent: number | undefined,
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    const cacheKey = hash(traversal.nonce, oid, String(parent ?? 'default'))
    const cached = cachedChanges(cacheKey)
    if (cached) return cached
    const parents = await commitParents(git, repo, traversal, oid, signal)
    if (parent !== undefined && parent > parents.length) throw invalidParent()
    const base = parents[(parent ?? 1) - 1]
    // Shallow commits retain their real parent IDs for display. An object
    // left in the local store outside this traversal is not a readable base.
    if (base && !traversal.positions.has(base)) throw unavailable()
    const parentKey = base ? String(parent ?? 1) : ''
    const key = hash(traversal.nonce, oid, parentKey)
    return readChanges(
      repo,
      { traversal, oid, base, cacheKey, key },
      (record) => fileChange(traversal, parentKey, record, false),
      signal,
    )
  }

  async function readChanges(
    repo: Repository,
    {
      traversal,
      oid,
      base,
      cacheKey,
      key,
    }: {
      traversal: Traversal
      oid: string
      base?: string
      cacheKey: string
      key: string
    },
    describe: (record: RawChange) => ReturnType<typeof fileChange>,
    signal: AbortSignal,
  ): Promise<ChangeList> {
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const output = await git(
      repo.root,
      [
        'diff-tree',
        '-r',
        '--no-commit-id',
        '--raw',
        '-z',
        '--no-ext-diff',
        '--no-textconv',
        '--ignore-submodules=none',
        '--find-renames',
        '-l1000',
        '--abbrev=' + width,
        ...(base ? [base, oid] : ['--root', oid]),
        '--',
      ],
      8 * MiB,
      signal,
    )
    const items: Change[] = []
    const pairs = new Map<string, Pair>()
    const rawPaths = new Map<string, { path: Buffer; previous?: Buffer }>()
    for (const record of rawChanges(output, width, oid)) {
      if (items.length >= 50000) throw unsupported()
      const { change, pair } = describe(record)
      items.push(change)
      pairs.set(change.comparisonId, pair)
      rawPaths.set(change.comparisonId, {
        path: record.path,
        previous: record.previous,
      })
    }
    const list = {
      traversal,
      key,
      items,
      pairs,
      rawPaths,
    }

    storeChanges(cacheKey, list)
    return list
  }
  return { changes, fileChange, treeChange, readChanges }
}

export type ChangeReader = ReturnType<typeof changeReader>
