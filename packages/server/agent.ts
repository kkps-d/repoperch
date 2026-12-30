import { randomUUID } from 'node:crypto'
import querystring from 'fast-querystring'
import { readInputSchema, type AgentRequest } from '@repoperch/contracts'
import { ReadError } from './git/index.ts'
import type { ReadOperation } from './service/reads.ts'
import { failure } from './service/response.ts'

type ReadInput = Extract<AgentRequest, { operation: 'read' }>['input']

export function createAgentReader(hostId: string, read: ReadOperation) {
  return async function agentRead(input: ReadInput, signal: AbortSignal, scope = hostId) {
    try {
      const { resource, target, oid, query } = readInputSchema.parse(input)
      // Match Fastify's handling of duplicate keys and encoded filters.
      const body = await read(resource, {
        target,
        oid,
        query: querystring.parse(query.slice(1)),
        scope,
        signal,
      })
      return { status: 200, body }
    } catch (error) {
      return failure(
        signal.aborted ? new ReadError(409, 'BUSY', 'Read canceled.', true) : error,
        randomUUID(),
      )
    }
  }
}
