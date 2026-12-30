import type { FastifyInstance } from 'fastify'
import { readResourceSchema, targetSchema } from '@repoperch/contracts'
import { reads } from '@repoperch/contracts/reads'
import type { ReadOperation } from '../service/reads.ts'
import { connected } from './setup.ts'
import { targetPath } from './paths.ts'

export function registerReadRoutes(server: FastifyInstance, hostId: string, read: ReadOperation) {
  for (const resource of readResourceSchema.options) {
    server.get(targetPath + reads[resource].path, async (request, reply) => {
      const target = targetSchema.parse(request.params)
      const { oid } = request.params as { oid?: string }
      return connected(reply, (signal) =>
        read(resource, { target, oid, query: request.query, scope: hostId, signal }),
      )
    })
  }
}
