import { randomUUID } from 'node:crypto'
import querystring from 'fast-querystring'
import { reads } from '@forkette/contracts/reads'
import { failure } from '../service/response.ts'
import { changeResources, type ChangeReads } from '../service/changes.ts'
import { ReadError } from '../git/index.ts'
import { type AsyncLocalStorage } from 'node:async_hooks'
import { type FastifyInstance } from 'fastify'
import {
  targetSchema,
  oidSchema,
  readInputSchema,
  type Target,
  type ReadResource,
} from '@forkette/contracts'
import { prefix } from './paths.ts'
import { invalid } from '../service/validation.ts'
import { type registerHostsRoutes } from './hosts.ts'

function isChangeRead(resource: ReadResource): resource is keyof ChangeReads {
  return changeResources.some((name) => name === resource)
}

export function createAgentReader(
  server: FastifyInstance,
  requestSignal: AsyncLocalStorage<AbortSignal>,
  hostId: string,
  navigator: ReturnType<typeof registerHostsRoutes>,
  changes: ChangeReads,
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
    if (isChangeRead(resource)) {
      try {
        const { target } = readInputSchema.parse(input)
        signal.throwIfAborted()
        // Match Fastify's query parser, including arrays for duplicate keys.
        const body = await changes[resource]({
          target,
          query: querystring.parse(query.slice(1)),
          signal,
        })
        signal.throwIfAborted()
        return { status: 200, body }
      } catch (error) {
        return failure(
          signal.aborted ? new ReadError(409, 'BUSY', 'Read canceled.', true) : error,
          randomUUID(),
        )
      }
    }
    const fields = targetSchema.parse(target)
    // Navigator resolves links in the caller's scope, which the HTTP route cannot infer.
    if (resource === 'navigator') {
      if (query) throw invalid()
      return { status: 200, body: await navigator(fields, scope, signal) }
    }
    const path = `${prefix}/hosts/${encodeURIComponent(fields.host)}/repositories/${encodeURIComponent(fields.repo)}/worktrees/${encodeURIComponent(fields.worktree)}`
    const leaf = reads[resource].path.replace(':oid', () => oidSchema.parse(input.oid))
    const response = await requestSignal.run(signal, () =>
      server.inject({
        url: path + leaf + query,
        headers: { host: '127.0.0.1', 'x-forkette': '1' },
      }),
    )
    return { status: response.statusCode, body: response.json() as unknown }
  }
}
