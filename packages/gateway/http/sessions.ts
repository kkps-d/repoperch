import type { FastifyRequest } from 'fastify'
import { attemptLimit, credentialsSchema, equalSecret, verifyPassword } from '../auth/password.ts'
import { forbidden, GatewayError, limited, offline, unauthorized } from '../problems.ts'
import { secretDigest, sessionMs, type Store } from '../storage/store.ts'
import { api, empty, envelope, opaqueToken, tokenFormat } from './paths.ts'
import type { RouteContext } from './context.ts'

const cookieName = '__Host-repoperch'
const cookieAttributes = 'Path=/; Secure; HttpOnly; SameSite=Strict'
const sessionData = <T>(session: T) => ({ mode: 'lan' as const, session })
function sessionToken(request: FastifyRequest) {
  const pairs = request.headers.cookie?.split(';') ?? []
  const tokens = pairs
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(cookieName + '='))
  const token = tokens.length === 1 ? tokens[0].slice(cookieName.length + 1) : ''
  return tokenFormat.test(token) ? token : undefined
}

export function sessionAccess(store: Store) {
  function principal(request: FastifyRequest) {
    const token = sessionToken(request)
    const session = token && store.session(secretDigest(token))
    return token && session ? { ...session, csrfToken: secretDigest('csrf:' + token) } : undefined
  }

  function requireSession(request: FastifyRequest) {
    const session = principal(request)
    if (!session) throw unauthorized()
    if (request.method !== 'GET') {
      const header = request.headers['x-repoperch-csrf']
      if (typeof header !== 'string' || !equalSecret(header, session.csrfToken)) throw forbidden()
    }
    return session
  }

  return { principal, requireSession }
}

export function sessionRoutes({ web, store, principal, requireSession, work }: RouteContext) {
  const loginAttempt = attemptLimit(5, 30, 60_000)
  web.get(api + '/session', async (request, reply) => {
    const session = principal(request)
    if (sessionToken(request) && !session)
      reply.header('Set-Cookie', `${cookieName}=; Max-Age=0; ${cookieAttributes}`)
    return envelope(
      sessionData(
        session
          ? { userId: session.userId, username: session.username, csrfToken: session.csrfToken }
          : null,
      ),
    )
  })
  web.post(api + '/session', async (request, reply) => {
    if (!loginAttempt(request.ip)) throw limited()
    const input = credentialsSchema.safeParse(request.body)
    const owner = store.owner()
    const denied = new GatewayError(
      401,
      'INVALID_CREDENTIALS',
      'The username or password is incorrect.',
    )
    const valid = await verifyPassword(input.success ? input.data.password : '', owner?.password)
    if (!valid || !input.success || !owner || input.data.username !== owner.username) throw denied
    if (reply.raw.destroyed) throw offline()
    const token = opaqueToken()
    if (!store.createSession(owner, secretDigest(token), Date.now())) throw denied
    const oldToken = sessionToken(request)
    if (oldToken) {
      const old = secretDigest(oldToken)
      store.revokeSession(old)
      work.cancelSession(old)
    }
    reply.header(
      'Set-Cookie',
      `${cookieName}=${token}; Max-Age=${sessionMs / 1000}; ${cookieAttributes}`,
    )
    return envelope(
      sessionData({
        userId: owner.id,
        username: owner.username,
        csrfToken: secretDigest('csrf:' + token),
      }),
    )
  })
  web.delete(api + '/session', async (request, reply) => {
    const session = requireSession(request)
    store.revokeSession(session.id)
    work.cancelSession(session.id)
    reply.header('Set-Cookie', `${cookieName}=; Max-Age=0; ${cookieAttributes}`)
    return envelope(sessionData(null))
  })
  web.post(api + '/session/activity', async (request) => {
    const session = requireSession(request)
    empty.parse(request.body ?? {})
    store.touch(session.id)
    return envelope({})
  })
}
