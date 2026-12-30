import { type AsyncLocalStorage } from 'node:async_hooks'
import { type FastifyInstance } from 'fastify'
import { targetSchema, oidSchema, type Target, type ReadResource } from '@forkette/contracts'
import { prefix } from './paths.ts'
import { invalid } from './validation.ts'
import { type registerHostsRoutes } from './hosts.ts'

export function createAgentReader(
  server: FastifyInstance,
  requestSignal: AsyncLocalStorage<AbortSignal>,
  hostId: string,
  navigator: ReturnType<typeof registerHostsRoutes>,
) {
  return async function read(
    input: {
      target: Target
      resource: ReadResource
      oid?: string
      query: string
    },
    signal: AbortSignal,
    scope = hostId,
  ) {
    const { target, resource, query } = input
    const fields = targetSchema.parse(target)
    // Navigator resolves links in the caller's scope, which the HTTP route cannot infer.
    if (resource === 'navigator') {
      if (query) throw invalid()
      return { status: 200, body: await navigator(fields, scope, signal) }
    }
    const path = `${prefix}/hosts/${encodeURIComponent(fields.host)}/repositories/${encodeURIComponent(fields.repo)}/worktrees/${encodeURIComponent(fields.worktree)}`
    const commit = resource === 'commit' || resource === 'commitChanges'
    const leaf = commit
      ? 'commits/' + oidSchema.parse(input.oid) + (resource === 'commitChanges' ? '/changes' : '')
      : resource
    const response = await requestSignal.run(signal, () =>
      server.inject({
        url: path + '/' + leaf + query,
        headers: { host: '127.0.0.1', 'x-forkette': '1' },
      }),
    )
    return { status: response.statusCode, body: response.json() as unknown }
  }
}
