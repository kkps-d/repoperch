import type { FastifyInstance } from 'fastify'
import { targetSchema } from '@forkette/contracts'
import { reads } from '@forkette/contracts/reads'
import { changeResources, type ChangeReads } from '../service/changes.ts'
import { connected } from './setup.ts'
import { targetPath } from './paths.ts'

export function registerChangesRoutes(server: FastifyInstance, operations: ChangeReads) {
  for (const resource of changeResources) {
    server.get(targetPath + reads[resource].path, async (request, reply) => {
      const target = targetSchema.parse(request.params)
      return connected<Awaited<ReturnType<ChangeReads[typeof resource]>>>(reply, (signal) =>
        operations[resource]({ target, query: request.query, signal }),
      )
    })
  }
}
