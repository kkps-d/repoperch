import type { SearchPage, SearchQuery } from '@repoperch/contracts'
import { hash, unavailable, unsupported, type Git, type Repository } from '../git/index.ts'
import { metadata } from '../git/metadata.ts'
import { pathLabel, rawChanges } from '../git/raw-changes.ts'
import type { Traversal } from './traversal.ts'
import { commit, commitParents } from './commits.ts'
import { cursorExpired, type HistoryCache } from './cache.ts'
const MiB = 1024 * 1024
function branchOrder(traversal: Traversal) {
  if (traversal.branchOrder) return traversal.branchOrder
  if (traversal.head.kind === 'unborn') return []
  // Topological order visits every child before its parents, including merge parents.
  const pending = new Set([traversal.head.oid])
  const order: string[] = []
  for (const row of traversal.order) {
    const [oid, ...parents] = row.split(' ')
    if (!pending.delete(oid)) continue
    order.push(row)
    for (const parent of parents) pending.add(parent)
  }
  traversal.branchOrder = order
  return order
}

// Git's -G matches added and removed lines. Quote every ERE operator and
// expand ASCII letters explicitly because the Git runner uses the C locale.
function literalPattern(query: string) {
  return query.replace(/[a-zA-Z]|[.*+?^${}()|[\]\\]/g, (char) =>
    /[a-zA-Z]/.test(char) ? '[' + char.toLowerCase() + char.toUpperCase() + ']' : '\\' + char,
  )
}

async function matchingPaths(
  git: Git,
  repo: Repository,
  oids: string[],
  query: SearchQuery,
  signal: AbortSignal,
) {
  const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
  const output = await git(
    repo.root,
    [
      'diff-tree',
      '--stdin',
      '--root',
      '-r',
      '-m',
      '--first-parent',
      '--raw',
      '-z',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-submodules=none',
      '--find-renames',
      '-l1000',
      '--abbrev=' + width,
      ...(query.mode === 'diff' ? ['-G' + literalPattern(query.query)] : []),
      '--',
    ],
    8 * MiB,
    signal,
    { input: oids.join('\n') + '\n' },
  )
  const matches = new Map<string, string[]>()
  const needle = query.query.toLowerCase()
  for (const { oid, path, previous } of rawChanges(output, width)) {
    if (
      query.mode === 'path' &&
      !path.toString().toLowerCase().includes(needle) &&
      !previous?.toString().toLowerCase().includes(needle)
    )
      continue
    const paths = matches.get(oid) ?? []
    if (paths.length < 10) paths.push(pathLabel(path))
    matches.set(oid, paths)
  }
  return matches
}

export function searchReader(git: Git, { current, assertCurrent }: HistoryCache) {
  const searchCursors = new Map<string, { key: string; offset: number }>()
  async function search(
    repo: Repository,
    query: SearchQuery & { limit: number },
    signal: AbortSignal,
  ): Promise<SearchPage> {
    const traversal = await current(repo, signal, query.generation)
    const { mode, scope, limit, cursor } = query
    const key = hash(traversal.nonce, mode, scope, query.query, String(limit))
    const prior = cursor && searchCursors.get(cursor)
    if (cursor && (!prior || prior.key !== key)) throw cursorExpired()
    const order = scope === 'branch' ? branchOrder(traversal) : traversal.order
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const needle = query.query.toLowerCase()
    const items: SearchPage['items'] = []
    const start = prior ? prior.offset : 0
    // Bound the work even for a rare match. A page can advance without a hit.
    const batchSize = mode === 'diff' ? 64 : mode === 'path' ? 256 : 1024
    const rows = order.slice(start, start + batchSize)
    const oids = rows.map((row) => row.slice(0, width))
    const byPath = mode === 'path' || mode === 'diff'
    // Git treats a shallow boundary as a root. A diff there would falsely
    // report every file as newly added. Also skip unavailable first parents.
    const readable = byPath
      ? oids.filter((oid, index) => {
          const parent = rows[index].slice(width + 1, width * 2 + 1)
          return !traversal.shallow.has(oid) && (!parent || traversal.positions.has(parent))
        })
      : oids
    const matches =
      byPath && readable.length
        ? await matchingPaths(git, repo, readable, query, signal)
        : undefined
    const candidates = matches ? readable.filter((oid) => matches.has(oid)) : readable
    const fields = candidates.length
      ? await metadata(git, repo, candidates, byPath ? 'summary' : mode, signal)
      : []
    const stride = byPath ? 4 : 5
    if (fields.length !== candidates.length * stride) throw unavailable()
    let bytes = 0
    let scanned = start + oids.length
    for (const [index, oid] of candidates.entries()) {
      signal.throwIfAborted()
      const values = fields.slice(index * stride, (index + 1) * stride)
      if (values[0] !== oid) throw unavailable()
      if (
        mode === 'message' &&
        !oid.startsWith(needle) &&
        !values[4].toLowerCase().includes(needle)
      )
        continue
      if (
        mode === 'author' &&
        !values[1].toLowerCase().includes(needle) &&
        !values[4].toLowerCase().includes(needle)
      )
        continue
      const parents = await commitParents(git, repo, traversal, oid, signal)
      const item = {
        ...commit(traversal, values, oid, parents),
        paths: matches?.get(oid) ?? [],
      }
      bytes += Buffer.byteLength(JSON.stringify(item))
      if (bytes > 8 * MiB) throw unsupported()
      items.push(item)
      if (items.length === limit || bytes >= MiB) {
        scanned = start + oids.indexOf(oid) + 1
        break
      }
    }
    assertCurrent(traversal)
    const nextCursor = scanned < order.length ? hash(key, String(scanned)) : null
    if (nextCursor) {
      if (searchCursors.size >= 1024) searchCursors.delete(searchCursors.keys().next().value!)
      searchCursors.set(nextCursor, { key, offset: scanned })
    }
    return {
      items,
      nextCursor,
      scanned,
      total: order.length,
      incomplete: readable.length < oids.length,
    }
  }

  return search
}
