import { reads } from '@forkette/contracts/reads'
import { targetSchema, type Host, type Target } from '@forkette/contracts'
import { hash, missing } from '../git/index.ts'
import { readRefs } from '../git/refs.ts'
import { navigatorData, type LinkResolver } from '../navigator.ts'
import { observeClone } from '../clones.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { prefix, targetPath } from './paths.ts'
import { empty, branchQuery, repositoriesQuery } from '../service/validation.ts'

export function registerHostsRoutes(
  { server, registeredRequest, repositories, git, pagination, whileConnected }: RouteContext,
  hostId: string,
  options: { localDataDirectory?: string },
  link: LinkResolver,
) {
  const { authorized, registered } = repositories
  const { page } = pagination

  server.get(prefix + '/hosts', async (request) => {
    empty.parse(request.query)
    const host: Host = {
      id: hostId,
      name: 'Local',
      online: true,
      lastContact: new Date().toISOString(),
      capabilities: [
        'status',
        'changes',
        'diff',
        'history',
        'avatars',
        'search',
        'compare',
        'compare-working',
        'files',
        'navigator',
        'events',
        'clones',
        'statistics',
        ...(options.localDataDirectory ? ['discovery'] : []),
      ],
    }
    return envelope([host])
  })
  server.get(prefix + '/hosts/:host/repositories', async (request) => {
    if ((request.params as { host: string }).host !== hostId) throw missing()
    const query = repositoriesQuery.parse(request.query)
    const items = repositories.list()
    return envelope(page(items, query, hash(hostId, JSON.stringify(items))))
  })
  server.get(targetPath + reads.clones.path, async (request, reply) => {
    const { branch } = branchQuery.parse(request.query)
    const repo = registeredRequest(request)
    const { data, generation } = await whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await observeClone(git, repo, branch, signal)
      await authorized(repo, signal)
      return result
    })
    return envelope(data, repo.checkout.target, generation)
  })
  async function navigator(target: Target, scope: string, signal: AbortSignal) {
    const repo = await authorized(registered(target), signal)
    const refs = await readRefs(git, repo, signal)
    const data = await navigatorData(git, repo, refs, (path) => link(scope, path), signal)
    await authorized(repo, signal)
    return envelope(data, repo.checkout.target, refs.generation)
  }
  server.get(targetPath + reads.navigator.path, async (request, reply) => {
    empty.parse(request.query)
    return whileConnected(reply, (signal) =>
      navigator(targetSchema.parse(request.params), hostId, signal),
    )
  })
  return navigator
}
