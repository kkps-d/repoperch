import { reads } from '@forkette/contracts/reads'
import { compareQuerySchema, compareWorkingQuerySchema } from '@forkette/contracts'
import { compareWorking } from '../changes/working-comparison.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { targetPath } from './paths.ts'
import { integer } from '../service/validation.ts'

export function registerCompareRoutes({
  server,
  registeredRequest,
  repositories,
  git,
  history,
  pagination,
  whileConnected,
}: RouteContext) {
  const { authorized } = repositories
  const { page } = pagination

  server.get(targetPath + reads.compare.path, async (request, reply) => {
    const query = compareQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await history.compare(repo, query, signal)
      await authorized(repo, signal)
      const data = page(result.items, query, result.key)
      history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
      return envelope({ ...result.comparison, ...data }, repo.checkout.target, query.generation)
    })
  })
  server.get(targetPath + reads['compare-working'].path, async (request, reply) => {
    const query = compareWorkingQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const { from, generation } = query
      const traversal = await history.pin(repo, generation, from, signal)
      const result = await compareWorking(git, repo, traversal.nonce, from, signal)
      await authorized(repo, signal)
      const data = page(result.items, query, result.snapshot)
      const working = { snapshot: result.snapshot, from }
      history.issue(traversal, data.items, result.pairs, undefined, working)
      return envelope({ ...working, ...data }, repo.checkout.target, generation)
    })
  })
}
