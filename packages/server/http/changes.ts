import { hash, stale, type ReadGuard } from '../git/index.ts'
import { compareWorking } from '../changes/working-comparison.ts'
import { preview } from '../changes/diff.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { targetPath } from './paths.ts'
import { empty, changesQuery, diffQuery, invalid } from './validation.ts'

export function registerChangesRoutes(
  {
    server,
    registeredRequest,
    repositories,
    git,
    history,
    snapshots,
    pagination,
    whileConnected,
  }: RouteContext,
  options: { scope?: ReadGuard },
) {
  const { authorized } = repositories
  const { page } = pagination
  const { current, previous, isExpired } = snapshots

  server.get(targetPath + '/status', async (request, reply) => {
    empty.parse(request.query)
    const repo = registeredRequest(request)
    const { status } = await whileConnected(reply, (signal) => current(repo, signal))
    return envelope(status, repo.checkout.target, status.snapshot)
  })
  server.get(targetPath + '/changes', async (request) => {
    const query = changesQuery.parse(request.query)
    // A changes cursor enumerates a frozen status result, even while an agent
    // edits files. Only status and diff need to touch the checkout again.
    const repo = registeredRequest(request)
    if (options.scope) await authorized(repo)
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
  })
  server.get(targetPath + '/diff', async (request, reply) => {
    const query = diffQuery.parse(request.query)
    const repo = registeredRequest(request)
    const target = repo.checkout.target
    const historical = history.comparison(repo, query.comparisonId)
    if (historical) {
      return whileConnected(reply, async (signal) => {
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
      })
    }
    if (!previous(target.worktree)?.pairs.has(query.comparisonId)) {
      if (isExpired(query.comparisonId, target.worktree)) throw stale()
      throw invalid()
    }
    const snapshot = await current(repo)
    const pair = snapshot.pairs.get(query.comparisonId)
    if (!pair) throw stale()
    return whileConnected(reply, async (signal) => {
      const data = await preview(git, repo, pair, query, signal)
      const verified = await current(repo, signal)
      if (verified.status.snapshot !== snapshot.status.snapshot) throw stale()
      return envelope(data, repo.checkout.target, snapshot.status.snapshot)
    })
  })
}
