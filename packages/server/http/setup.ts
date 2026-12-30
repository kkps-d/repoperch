import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { targetSchema, type Target } from '@repoperch/contracts'
import { type Repository } from '../git/index.ts'
import { installMiddleware } from './middleware.ts'

export { envelope } from '../service/response.ts'

export async function connected<T>(reply: FastifyReply, read: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  reply.raw.once('close', cancel)
  if (reply.raw.destroyed) cancel()
  try {
    return await read(controller.signal)
  } finally {
    reply.raw.off('close', cancel)
  }
}

export function createHttp(
  options: { origins?: string[]; localDataDirectory?: string },
  registered: (target: Target) => Repository,
) {
  const server = Fastify({
    exposeHeadRoutes: false,
    logger: false,
    requestIdHeader: false,
  })
  installMiddleware(server, options)
  const registeredRequest = (request: FastifyRequest) =>
    registered(targetSchema.parse(request.params))
  return { server, registeredRequest }
}
