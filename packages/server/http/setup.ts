import { type AsyncLocalStorage } from 'node:async_hooks'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { targetSchema, type Target } from '@forkette/contracts'
import { type Repository } from '../git/index.ts'
import { installMiddleware } from './middleware.ts'

export function envelope<T>(data: T, target?: Target, generation?: string) {
  return { data, observedAt: new Date().toISOString(), target, generation }
}

export async function connected<T>(
  reply: FastifyReply,
  read: (signal: AbortSignal) => Promise<T>,
  injected?: AbortSignal,
) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  reply.raw.once('close', cancel)
  if (reply.raw.destroyed) cancel()
  try {
    const signal = injected ? AbortSignal.any([controller.signal, injected]) : controller.signal
    return await read(signal)
  } finally {
    reply.raw.off('close', cancel)
  }
}

export function createHttp(
  options: { origins?: string[]; localDataDirectory?: string },
  requestSignal: AsyncLocalStorage<AbortSignal>,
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
  const whileConnected = <T>(reply: FastifyReply, read: (signal: AbortSignal) => Promise<T>) =>
    connected(reply, read, requestSignal.getStore())
  return { server, registeredRequest, whileConnected }
}
