import { z } from 'zod'
import { type FastifyInstance } from 'fastify'
import { ReadError, missing, unavailable } from '../git/index.ts'
import { invalid } from './validation.ts'
import { prefix, localHostPath } from './paths.ts'

const discoveryPosts = new Set(
  ['browse', 'inspect', 'register', 'forget'].map((name) => localHostPath + '/' + name),
)
const forbidden = () => new ReadError(403, 'FORBIDDEN', 'This request is not authorized.')
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i
export function installMiddleware(
  server: FastifyInstance,
  options: { origins?: string[]; localDataDirectory?: string },
) {
  server.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/') && !request.routeOptions.url?.startsWith(prefix + '/'))
      return
    reply.header('Cache-Control', 'private, no-store')
    const route = request.routeOptions.url ?? ''
    const discoveryPost =
      options.localDataDirectory && request.method === 'POST' && discoveryPosts.has(route)
    if (request.method !== 'GET' && !discoveryPost)
      throw new ReadError(405, 'READ_ONLY', 'This endpoint only supports GET requests.')
    const { host, origin } = request.headers
    if (
      !host ||
      !loopback.test(host) ||
      request.headers['x-forkette'] !== '1' ||
      request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin &&
        origin !== 'http://' + host &&
        origin !== 'https://' + host &&
        !options.origins?.includes(origin))
    ) {
      throw forbidden()
    }
    if (
      discoveryPost &&
      ((origin !== undefined && origin !== 'http://' + host) ||
        (request.headers['sec-fetch-site'] !== undefined &&
          request.headers['sec-fetch-site'] !== 'same-origin') ||
        !/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? ''))
    ) {
      throw forbidden()
    }
  })
  server.setErrorHandler((error, request, reply) => {
    const issue =
      error instanceof ReadError
        ? error
        : error instanceof z.ZodError
          ? invalid()
          : (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? missing()
            : unavailable()
    return reply.code(issue.status).send({
      error: {
        code: issue.code,
        message: issue.message,
        retryable: issue.retryable,
        requestId: request.id,
      },
    })
  })
  server.setNotFoundHandler(async () => {
    throw missing()
  })
}
