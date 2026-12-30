import { compareQuerySchema, compareWorkingQuerySchema } from '@repoperch/contracts'
import { compareWorking } from '../changes/working-comparison.ts'
import { type ReadContext, type ReadRequest } from './context.ts'
import { envelope } from './response.ts'
import { integer } from './validation.ts'

export function createCompareReads({ repositories, git, history, pagination }: ReadContext) {
  const { authorized, registered } = repositories
  const { page } = pagination

  async function compare(request: ReadRequest) {
    const { signal } = request
    const query = compareQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registered(request.target)
    await authorized(repo, signal)
    const result = await history.compare(repo, query, signal)
    await authorized(repo, signal)
    const data = page(result.items, query, result.key)
    history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
    return envelope({ ...result.comparison, ...data }, repo.checkout.target, query.generation)
  }
  async function working(request: ReadRequest) {
    const { signal } = request
    const query = compareWorkingQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registered(request.target)
    await authorized(repo, signal)
    const { from, generation } = query
    const traversal = await history.pin(repo, generation, from, signal)
    const result = await compareWorking(git, repo, traversal.nonce, from, signal)
    await authorized(repo, signal)
    const data = page(result.items, query, result.snapshot)
    const working = { snapshot: result.snapshot, from }
    history.issue(traversal, data.items, result.pairs, undefined, working)
    return envelope({ ...working, ...data }, repo.checkout.target, generation)
  }

  return { compare, 'compare-working': working }
}
