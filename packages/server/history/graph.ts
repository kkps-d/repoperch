import type { Commit, GraphRow } from '@repoperch/contracts'
import { hash, unavailable, unsupported, type Git, type Repository } from '../git/index.ts'
import { metadata } from '../git/metadata.ts'
import { commit, commitParents } from './commits.ts'
import { cursorExpired, type HistoryCache } from './cache.ts'
const graphColors = 8
type Lane = { oid: string; color: number }
type Checkpoint = { offset: number; lanes: Lane[]; color: number }
export type Cursor = Checkpoint & { limit: number }
function graphRow(
  node: Commit,
  state: Checkpoint,
  positions: Map<string, number>,
  shallow: boolean,
): GraphRow {
  const prior = state.lanes
  const occupied = prior.findIndex((lane) => lane.oid === node.oid)
  const connected = occupied !== -1
  const lane = connected ? occupied : prior.length
  const nextColor = () => state.color++ % graphColors
  const color = connected ? prior[lane].color : nextColor()
  const next = prior.filter((_, index) => index !== occupied)
  const pending = new Set(next.map((entry) => entry.oid))
  let insertion = lane
  for (const [index, oid] of node.parents.entries()) {
    if (shallow || !positions.has(oid) || pending.has(oid)) continue
    if (next.length >= 1024) throw unsupported()
    next.splice(insertion++, 0, {
      oid,
      color: index === 0 ? color : nextColor(),
    })
    pending.add(oid)
  }
  const columns = new Map(next.map((entry, index) => [entry.oid, index]))
  const edges: GraphRow['edges'] = []
  for (const [from, entry] of prior.entries()) {
    if (from !== occupied)
      edges.push({
        from,
        to: columns.get(entry.oid)!,
        color: entry.color,
        through: true,
      })
  }
  for (const parent of node.parents) {
    const to = shallow ? undefined : columns.get(parent)
    edges.push(
      to === undefined
        ? { from: lane, to: lane, color, boundary: true, parent }
        : { from: lane, to, color: next[to].color, parent },
    )
  }
  state.lanes = next
  return {
    ...node,
    lane,
    color,
    connected,
    incoming: prior.length,
    outgoing: next.length,
    edges,
  }
}

type CursorQuery = { limit: number; cursor?: string; stash?: string }

export function graphReader(git: Git, cache: HistoryCache) {
  const { current, cursors, removeIdle, assertCurrent } = cache
  async function page(repo: Repository, query: CursorQuery, signal: AbortSignal) {
    removeIdle()
    const traversal = query.cursor
      ? cursors.get(query.cursor)
      : await current(repo, signal, undefined, query.stash)
    const checkpoint = query.cursor && traversal?.cursors.get(query.cursor)
    if (
      !traversal ||
      traversal.target !== repo.checkout.target.worktree ||
      (query.cursor && (!checkpoint || checkpoint.limit !== query.limit))
    )
      throw cursorExpired()
    traversal.updated = Date.now()
    const state = checkpoint ? { ...checkpoint } : { offset: 0, lanes: [], color: 0 }
    const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
    const oids = traversal.order
      .slice(state.offset, state.offset + query.limit)
      .map((row) => row.slice(0, width))
    const items: GraphRow[] = []
    if (oids.length) {
      const fields = await metadata(git, repo, oids, 'summary', signal)
      if (fields.length !== oids.length * 4) throw unavailable()
      for (const [index, oid] of oids.entries()) {
        const parents = await commitParents(git, repo, traversal, oid, signal)
        const shallow = traversal.shallow.has(oid)
        const node = commit(traversal, fields.slice(index * 4, index * 4 + 4), oid, parents)
        items.push(graphRow(node, state, traversal.positions, shallow))
      }
    }
    assertCurrent(traversal)
    state.offset += oids.length
    const nextCursor =
      state.offset < traversal.order.length
        ? hash(traversal.nonce, 'graph cursor', String(query.limit), String(state.offset))
        : null
    if (nextCursor) {
      if (!traversal.cursors.has(nextCursor) && traversal.cursors.size >= 4096) {
        const oldest = traversal.cursors.keys().next().value!
        traversal.cursors.delete(oldest)
        cursors.delete(oldest)
      }
      traversal.cursors.set(nextCursor, { ...state, limit: query.limit })
      cursors.set(nextCursor, traversal)
    }
    return {
      generation: traversal.generation,
      data: {
        items,
        nextCursor,
        head: traversal.head,
        upstream: traversal.upstream,
      },
    }
  }

  return page
}
