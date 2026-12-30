import { type Host } from '@repoperch/contracts'
import { hash, missing } from '../git/index.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { prefix } from './paths.ts'
import { empty, repositoriesQuery } from '../service/validation.ts'

export function registerHostsRoutes(
  { server, repositories, pagination }: RouteContext,
  hostId: string,
  options: { localDataDirectory?: string },
) {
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
}
