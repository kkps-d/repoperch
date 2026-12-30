import { hash, stale } from '../git/index.ts'
import { compareWorking } from '../changes/working-comparison.ts'
import { preview } from '../changes/diff.ts'
import { envelope } from './response.ts'
import { empty, changesQuery, diffQuery, invalid } from './validation.ts'
import type { ReadContext, ReadRequest } from './context.ts'

export const changeResources = ['status', 'changes', 'diff'] as const
export function createChangeReads(
  { repositories, git, history, snapshots, pagination }: ReadContext,
  scoped: boolean,
) {
  const { authorized, registered } = repositories
  const { page } = pagination
  const { current, previous, isExpired } = snapshots

  async function status({ target, query: raw, signal }: ReadRequest) {
    empty.parse(raw)
    const repo = registered(target)
    const { status } = await current(repo, signal)
    return envelope(status, repo.checkout.target, status.snapshot)
  }
  async function changes({ target, query: raw, signal }: ReadRequest) {
    const query = changesQuery.parse(raw)
    // A changes cursor enumerates a frozen status result, even while an agent
    // edits files. Only status and diff need to touch the checkout again.
    const repo = registered(target)
    if (scoped) await authorized(repo, signal)
    const snapshot = previous(repo.checkout.target.worktree)
    if (!snapshot || query.snapshot !== snapshot.status.snapshot) throw stale()
    const filter = (query.filter ?? '').toLowerCase()
    const items = !filter
      ? snapshot.changes[query.side]
      : snapshot.changes[query.side].filter(
          (change) =>
            change.displayPath.toLowerCase().includes(filter) ||
            change.previousPath?.toLowerCase().includes(filter),
        )
    return envelope(
      page(items, query, hash(query.snapshot, query.side, filter)),
      repo.checkout.target,
      query.snapshot,
    )
  }
  async function diff({ target: requested, query: raw, signal }: ReadRequest) {
    const query = diffQuery.parse(raw)
    const repo = registered(requested)
    const target = repo.checkout.target
    const historical = history.comparison(repo, query.comparisonId)
    if (historical) {
      await authorized(repo, signal)
      const working = historical.working
      if (!working) {
        const data = await preview(git, repo, historical.pair, query, signal)
        return envelope(data, target, historical.generation)
      }
      const read = () => compareWorking(git, repo, historical.nonce, working.from, signal)
      const before = await read()
      const pair = before.pairs.get(query.comparisonId)
      if (before.snapshot !== working.snapshot || !pair) throw stale()
      const data = await preview(git, repo, pair, query, signal)
      if ((await read()).snapshot !== working.snapshot) throw stale()
      await authorized(repo, signal)
      return envelope(data, target, working.snapshot)
    }
    if (!previous(target.worktree)?.pairs.has(query.comparisonId)) {
      if (isExpired(query.comparisonId, target.worktree)) throw stale()
      throw invalid()
    }
    const snapshot = await current(repo, signal)
    const pair = snapshot.pairs.get(query.comparisonId)
    if (!pair) throw stale()
    const data = await preview(git, repo, pair, query, signal)
    const verified = await current(repo, signal)
    if (verified.status.snapshot !== snapshot.status.snapshot) throw stale()
    return envelope(data, repo.checkout.target, snapshot.status.snapshot)
  }

  return { status, changes, diff }
}
export type ChangeReads = ReturnType<typeof createChangeReads>
