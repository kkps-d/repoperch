import type { ComparePage, CompareQuery } from '@repoperch/contracts'
import {
  hash,
  ReadError,
  unavailable,
  unsupported,
  type Git,
  type Repository,
} from '../git/index.ts'
import { lines, shallowFile } from '../git/refs.ts'
import { revisionMissing, type Traversal } from './traversal.ts'
import { cursorExpired, type ChangeList, type HistoryCache } from './cache.ts'
import type { ChangeReader } from './changes.ts'
const MiB = 1024 * 1024
type TreeComparison = Omit<ComparePage, 'items' | 'nextCursor'>

export function comparisonReader(
  git: Git,
  { current, cachedChanges }: HistoryCache,
  { treeChange, readChanges }: ChangeReader,
) {
  async function checkShallow(repo: Repository, traversal: Traversal) {
    const shallow = new Set(lines(await shallowFile(repo)))
    if (
      shallow.size !== traversal.shallow.size ||
      [...shallow].some((oid) => !traversal.shallow.has(oid))
    )
      throw cursorExpired()
  }

  async function timestampOrder(repo: Repository, from: string, to: string, signal: AbortSignal) {
    const output = await git(
      repo.root,
      ['rev-list', '--no-walk=unsorted', '--timestamp', from, to, '--'],
      256,
      signal,
    )
    const timestamps = new Map(
      lines(output).map((line) => {
        const [timestamp, oid] = line.split(' ')
        return [oid, Number(timestamp)]
      }),
    )
    const first = timestamps.get(from)
    const second = timestamps.get(to)
    if (
      first === undefined ||
      second === undefined ||
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(second)
    )
      throw unavailable()
    return first < second || (first === second && from < to) ? [from, to] : [to, from]
  }

  async function compare(
    repo: Repository,
    query: CompareQuery,
    signal: AbortSignal,
  ): Promise<ChangeList & { comparison: TreeComparison }> {
    const { mode, generation, auto } = query
    let { from, to } = query
    const invalidBase = () =>
      new ReadError(400, 'INVALID_QUERY', 'The selected merge base is invalid.')
    if (mode === 'direct' && query.base) throw invalidBase()
    if (mode === 'merge-base' && auto)
      throw new ReadError(400, 'INVALID_QUERY', 'Automatic ordering requires direct mode.')
    const traversal = await current(repo, signal, generation)
    if (!traversal.positions.has(from) || !traversal.positions.has(to)) throw revisionMissing()
    const key = hash(traversal.nonce, 'compare page', from, to, mode, query.base ?? '', auto ?? '')
    let status: TreeComparison['status'] = 'ready'
    let bases: string[] = []
    let base: string | null = null
    if (mode === 'merge-base' || auto) {
      await checkShallow(repo, traversal)
      const candidates =
        from === to
          ? [from]
          : lines(
              await git(repo.root, ['merge-base', '--all', from, to], 1024 * 65, signal, {
                allowedExitCodes: [1],
              }),
            )
      if (candidates.length > 1024) throw unsupported()
      if (candidates.some((oid) => !traversal.positions.has(oid))) throw unavailable()
      if (auto) {
        if (candidates.includes(to)) [from, to] = [to, from]
        else if (!candidates.includes(from))
          [from, to] = await timestampOrder(repo, from, to, signal)
      } else {
        // Boundaries behind a known base cannot change the result. A boundary
        // in the remaining history may hide another best common ancestor.
        let incomplete = false
        if (traversal.shallow.size && !candidates.includes(from) && !candidates.includes(to)) {
          const roots = [from, to, ...candidates.map((oid) => '^' + oid)]
          const remaining = await git(repo.root, ['rev-list', '--stdin', '--'], 16 * MiB, signal, {
            input: roots.join('\n') + '\n',
          })
          incomplete = lines(remaining).some((oid) => traversal.shallow.has(oid))
        }
        if (incomplete) status = 'shallow'
        else if (!candidates.length) status = 'none'
        else {
          bases = candidates.sort()
          if (query.base && !bases.includes(query.base)) throw invalidBase()
          base = query.base ?? (bases.length === 1 ? bases[0] : null)
          if (!base) status = 'multiple'
        }
        if (query.base && !base) throw invalidBase()
      }
      await checkShallow(repo, traversal)
    }
    const comparison = { from, to, mode, base, bases, status }
    if (status !== 'ready')
      return {
        comparison,
        traversal,
        key,
        items: [],
        pairs: new Map(),
        rawPaths: new Map(),
      }
    const source = base ?? from
    const cacheKey = hash(traversal.nonce, 'compare trees', mode, source, to)
    const sourceLabel = (base ? 'Merge base ' : 'From ') + source.slice(0, 8)
    const list =
      cachedChanges(cacheKey) ??
      (await readChanges(
        repo,
        { traversal, oid: to, base: source, key, cacheKey },
        (record) =>
          treeChange(traversal, cacheKey, [sourceLabel, 'To ' + to.slice(0, 8)], record, false),
        signal,
      ))
    return { ...list, key, comparison }
  }

  return compare
}
