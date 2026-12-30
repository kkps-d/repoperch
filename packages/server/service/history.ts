import {
  oidSchema,
  avatarQuerySchema,
  searchQuerySchema,
  statisticsQuerySchema,
} from '@repoperch/contracts'
import { repositoryStatistics } from '../statistics.ts'
import { type ReadContext, type ReadRequest } from './context.ts'
import { envelope } from './response.ts'
import { historyQuery, commitQuery, commitChangesQuery, integer } from './validation.ts'

export function createHistoryReads({ repositories, git, history, pagination }: ReadContext) {
  const { authorized, registered } = repositories
  const { page, commitGeneration } = pagination

  async function getHistory(request: ReadRequest) {
    const { signal } = request
    const query = historyQuery.parse(request.query)
    const repo = await authorized(registered(request.target), signal)
    const { data, generation } = await history.page(repo, query, signal)
    return envelope(data, repo.checkout.target, generation)
  }
  async function search(request: ReadRequest) {
    const { signal } = request
    const query = searchQuerySchema
      .extend({ limit: integer(1, 100).default(50) })
      .parse(request.query)
    const repo = registered(request.target)
    await authorized(repo, signal)
    const data = await history.search(repo, query, signal)
    await authorized(repo, signal)

    return envelope(data, repo.checkout.target, query.generation)
  }
  async function statistics(request: ReadRequest) {
    const { signal } = request
    const query = statisticsQuerySchema.parse(request.query)
    const repo = registered(request.target)
    await authorized(repo, signal)
    const { data, generation } = await repositoryStatistics(git, repo, query, signal)
    await authorized(repo, signal)
    return envelope(data, repo.checkout.target, generation)
  }
  async function avatars(request: ReadRequest) {
    const { signal } = request
    const { generation, oids } = avatarQuerySchema.parse(request.query)
    const repo = await authorized(registered(request.target), signal)
    const data = await history.avatars(repo, generation, [...new Set(oids)], signal)
    return envelope(data, repo.checkout.target, generation)
  }
  async function commit(request: ReadRequest) {
    const { signal } = request
    const oid = oidSchema.parse(request.oid)
    const { generation } = commitQuery.parse(request.query)
    const repo = await authorized(registered(request.target), signal)
    const { data, traversal } = await history.detail(repo, oid, generation, signal)
    return envelope(data, repo.checkout.target, traversal.generation)
  }
  async function commitChanges(request: ReadRequest) {
    const { signal } = request
    const oid = oidSchema.parse(request.oid)
    const query = commitChangesQuery.parse(request.query)
    const repo = await authorized(registered(request.target), signal)
    const target = repo.checkout.target.worktree
    const generation = commitGeneration(target, query)
    const result = await history.changes(repo, oid, generation, query.parent, signal)
    const data = page(result.items, query, result.key, {
      target,
      generation: result.traversal.generation,
    })
    history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
    return envelope(data, repo.checkout.target, result.traversal.generation)
  }

  return { history: getHistory, search, statistics, avatars, commit, commitChanges }
}
