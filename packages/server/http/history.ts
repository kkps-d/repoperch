import { reads } from '@forkette/contracts/reads'
import { avatarQuerySchema, searchQuerySchema, statisticsQuerySchema } from '@forkette/contracts'
import { repositoryStatistics } from '../statistics.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { targetPath } from './paths.ts'
import {
  historyQuery,
  commitParams,
  commitQuery,
  commitChangesQuery,
  integer,
} from '../service/validation.ts'

export function registerHistoryRoutes({
  server,
  registeredRequest,
  repositories,
  git,
  history,
  pagination,
  whileConnected,
}: RouteContext) {
  const { authorized } = repositories
  const { page, commitGeneration } = pagination

  server.get(targetPath + reads.history.path, async (request, reply) => {
    const query = historyQuery.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const { data, generation } = await whileConnected(reply, (signal) =>
      history.page(repo, query, signal),
    )
    return envelope(data, repo.checkout.target, generation)
  })
  server.get(targetPath + reads.search.path, async (request, reply) => {
    const query = searchQuerySchema
      .extend({ limit: integer(1, 100).default(50) })
      .parse(request.query)
    const repo = registeredRequest(request)
    const data = await whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await history.search(repo, query, signal)
      await authorized(repo, signal)
      return result
    })
    return envelope(data, repo.checkout.target, query.generation)
  })
  server.get(targetPath + reads.statistics.path, async (request, reply) => {
    const query = statisticsQuerySchema.parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const { data, generation } = await repositoryStatistics(git, repo, query, signal)
      await authorized(repo, signal)
      return envelope(data, repo.checkout.target, generation)
    })
  })
  server.get(targetPath + reads.avatars.path, async (request, reply) => {
    const { generation, oids } = avatarQuerySchema.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const data = await whileConnected(reply, (signal) =>
      history.avatars(repo, generation, [...new Set(oids)], signal),
    )
    return envelope(data, repo.checkout.target, generation)
  })
  server.get(targetPath + reads.commit.path, async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const { generation } = commitQuery.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const { data, traversal } = await whileConnected(reply, (signal) =>
      history.detail(repo, oid, generation, signal),
    )
    return envelope(data, repo.checkout.target, traversal.generation)
  })
  server.get(targetPath + reads.commitChanges.path, async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const query = commitChangesQuery.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const target = repo.checkout.target.worktree
    const generation = commitGeneration(target, query)
    const result = await whileConnected(reply, (signal) =>
      history.changes(repo, oid, generation, query.parent, signal),
    )
    const data = page(result.items, query, result.key, {
      target,
      generation: result.traversal.generation,
    })
    history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
    return envelope(data, repo.checkout.target, result.traversal.generation)
  })
}
