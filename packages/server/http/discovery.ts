import { dirname } from 'node:path'
import { type FastifyInstance } from 'fastify'
import { type createDiscovery } from '@repoperch/discovery'
import { browseInputSchema, inspectInputSchema, forgetInputSchema } from '@repoperch/contracts'
import { localHostPath } from './paths.ts'
import { envelope, connected } from './setup.ts'
import { empty, invalid } from '../service/validation.ts'

export function registerDiscoveryRoutes(
  server: FastifyInstance,
  discovery: Awaited<ReturnType<typeof createDiscovery>>,
  hostId: string,
  seeds: string[],
) {
  server.get(localHostPath + '/locations', async (request) => {
    empty.parse(request.query)
    return envelope(await discovery.locations(hostId, seeds.map(dirname)))
  })
  server.post(localHostPath + '/browse', async (request, reply) => {
    empty.parse(request.query)
    const input = browseInputSchema.parse(request.body)
    return envelope(await connected(reply, (signal) => discovery.browse(hostId, input, signal)))
  })
  server.post(localHostPath + '/inspect', async (request, reply) => {
    empty.parse(request.query)
    const { handle } = inspectInputSchema.parse(request.body)
    return envelope(await connected(reply, (signal) => discovery.inspect(hostId, handle, signal)))
  })
  server.post(localHostPath + '/register', async (request, reply) => {
    empty.parse(request.query)
    const { handle } = inspectInputSchema.parse(request.body)
    return envelope(await connected(reply, (signal) => discovery.add(hostId, handle, signal)))
  })
  server.post(localHostPath + '/forget', async (request, reply) => {
    empty.parse(request.query)
    const { target } = forgetInputSchema.parse(request.body)
    if (target.host !== hostId) throw invalid()
    return envelope(await connected(reply, (signal) => discovery.forget(target, signal)))
  })
}
