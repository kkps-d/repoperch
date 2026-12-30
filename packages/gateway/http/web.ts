import Fastify from 'fastify'
import serveStatic from '@fastify/static'
import { z } from 'zod'
import type { Certificates } from '../auth/certificates.ts'
import { forbidden, GatewayError, invalid, missing } from '../problems.ts'
import { api } from './paths.ts'

export function createWeb(certificates: Certificates, url: URL, frontend?: string) {
  const web = Fastify({
    https: certificates.server,
    bodyLimit: 32 * 1024,
    requestIdHeader: false,
    exposeHeadRoutes: false,
    requestTimeout: 15_000,
  })
  web.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('X-Frame-Options', 'DENY')
    reply.header('Cross-Origin-Resource-Policy', 'same-origin')
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://gravatar.com/avatar/; " +
        "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    if (request.url === '/health') return
    if (request.headers.host !== url.host) throw forbidden()
    if (!request.url.startsWith('/api/')) return
    reply.header('Cache-Control', 'private, no-store')
    const { origin } = request.headers
    if (request.url === api + '/pair') {
      if (origin || request.headers['sec-fetch-site']) throw forbidden()
      return
    }
    if (
      request.headers['x-repoperch'] !== '1' ||
      request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin && origin !== url.origin) ||
      (request.method !== 'GET' && origin !== url.origin)
    )
      throw forbidden()
  })
  web.setErrorHandler((error, request, reply) => {
    const issue =
      error instanceof GatewayError
        ? error
        : error instanceof z.ZodError
          ? invalid()
          : typeof error === 'object' &&
              error &&
              'statusCode' in error &&
              Number(error.statusCode) < 500
            ? invalid()
            : new GatewayError(500, 'GATEWAY_ERROR', 'The gateway could not complete the request.')
    return reply.code(issue.status).send({
      error: {
        code: issue.code,
        message: issue.message,
        retryable: issue.retryable,
        requestId: request.id,
      },
    })
  })
  web.setNotFoundHandler(() => {
    throw missing()
  })
  web.get('/health', async () => ({ status: 'ok' }))
  web.get('/ca.crt', async (_request, reply) =>
    reply.type('application/x-pem-file').header('Cache-Control', 'no-store').send(certificates.ca),
  )
  if (frontend) web.register(serveStatic, { root: frontend })

  return web
}
