import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import serveStatic from '@fastify/static'
import { randomBytes, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { z } from 'zod'
import {
  agentProtocolVersion,
  avatarHashesSchema,
  navigatorSchema,
  browseInputSchema,
  changeSchema,
  checkoutSchema,
  cloneSchema,
  commitDetailSchema,
  diffSchema,
  directorySchema,
  envelopeSchema,
  eventId,
  forgetInputSchema,
  historyPageSchema,
  searchPageSchema,
  comparePageSchema,
  compareWorkingPageSchema,
  statisticsSchema,
  treePageSchema,
  revisionBlobSchema,
  fileHistoryPageSchema,
  blamePageSchema,
  hostNameSchema,
  inspectionSchema,
  inspectInputSchema,
  issueSchema,
  locationsSchema,
  oidSchema,
  pageSchema,
  pairInputSchema,
  statusSchema,
  targetSchema,
  type Host,
  type ReadResource,
  type Target,
} from '@forkette/contracts'
import { createAgentListener, type AgentInputs } from './agents.ts'
import { attemptLimit, credentialsSchema, equalSecret, verifyPassword } from './auth.ts'
import { gatewayCertificates, publicAddress } from './certificates.ts'
import {
  agentError,
  busy,
  expiredCursor,
  forbidden,
  GatewayError,
  invalid,
  limited,
  missing,
  offline,
  sameTarget,
  unauthorized,
} from './problems.ts'
import { openStore, pairingMs, secretDigest, sessionMs, type Device } from './store.ts'

const api = '/api/v1'
const hostPath = api + '/hosts/:host'
const targetPath = hostPath + '/repositories/:repo/worktrees/:worktree'
const cookieName = '__Host-forkette'
const cookieAttributes = 'Path=/; Secure; HttpOnly; SameSite=Strict'
const tokenFormat = /^[a-f0-9]{64}$/
const opaqueToken = () => randomBytes(32).toString('hex')
const empty = z.strictObject({})
const hostParams = z.object({ host: z.uuid() })
const targetParams = targetSchema.extend({
  host: z.uuid(),
  repo: z.string().regex(tokenFormat),
  worktree: z.string().regex(tokenFormat),
})
const inventoryQuery = z.strictObject({
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(250)).default(100),
  cursor: z.string().regex(tokenFormat).optional(),
})
const capabilities = ['status', 'changes', 'diff', 'history', 'navigator', 'events', 'discovery', 'clones']
const resources = {
  navigator: navigatorSchema,
  clones: cloneSchema,
  status: statusSchema,
  changes: pageSchema(changeSchema),
  history: historyPageSchema,
  avatars: avatarHashesSchema,
  search: searchPageSchema,
  compare: comparePageSchema,
  'compare-working': compareWorkingPageSchema,
  statistics: statisticsSchema,
  tree: treePageSchema,
  blob: revisionBlobSchema,
  'file-history': fileHistoryPageSchema,
  blame: blamePageSchema,
  commit: commitDetailSchema,
  commitChanges: pageSchema(changeSchema),
  diff: diffSchema,
} as const
const readRoutes = {
  navigator: '/navigator',
  clones: '/clones',
  status: '/status',
  changes: '/changes',
  history: '/history',
  avatars: '/avatars',
  search: '/search',
  compare: '/compare',
  'compare-working': '/compare-working',
  statistics: '/statistics',
  tree: '/tree',
  blob: '/blob',
  'file-history': '/file-history',
  blame: '/blame',
  commit: '/commits/:oid',
  commitChanges: '/commits/:oid/changes',
  diff: '/diff',
} satisfies Record<ReadResource, string>
const agentIssue = z.object({ error: issueSchema })
const publicFailures = new Set([400, 403, 404, 409, 410, 422, 429, 500, 503, 504])
const sessionData = <T>(session: T) => ({ mode: 'lan' as const, session })
const envelope = <T>(data: T) => ({ data, observedAt: new Date().toISOString() })

function sessionToken(request: FastifyRequest) {
  const pairs = request.headers.cookie?.split(';') ?? []
  const tokens = pairs
    .map((pair) => pair.trim())
    .filter((pair) => pair.startsWith(cookieName + '='))
  const token = tokens.length === 1 ? tokens[0].slice(cookieName.length + 1) : ''
  return tokenFormat.test(token) ? token : undefined
}

type Options = {
  directory: string
  publicUrl: string
  bind?: string
  webPort?: number
  agentPort?: number
  agentListenPort?: number
  frontend?: string
}
type ActiveWork = { sessionId: string; controller: AbortController; target?: Target }

export function createGateway(options: Options) {
  const address = publicAddress(options.publicUrl)
  const { url, ip } = address
  const directory = resolve(options.directory)
  const store = openStore(directory)
  const certificates = (() => {
    try {
      return store.startup(() => gatewayCertificates(directory, address))
    } catch (error) {
      store.close()
      throw error
    }
  })()
  const bind = options.bind ?? ip
  const webPort = options.webPort ?? (Number(url.port) || 443)
  const agentPort = options.agentPort ?? 4318
  const agents = createAgentListener(store, certificates)
  const web = Fastify({
    https: certificates.server,
    bodyLimit: 32 * 1024,
    requestIdHeader: false,
    exposeHeadRoutes: false,
    requestTimeout: 15_000,
  })
  const agentUrl = `wss://${url.hostname}:${agentPort}/agent`
  const loginAttempt = attemptLimit(5, 30, 60_000)
  const pairAttempt = attemptLimit(8, 40, 60_000)
  let signInFlight = 0
  const active = new Set<ActiveWork>()
  const registering = new Set<string>()
  const cursors = new Map<
    string,
    {
      scope: string
      host: string
      limit: number
      inventory: string
      offset: number
      expires: number
    }
  >()

  function principal(request: FastifyRequest) {
    const token = sessionToken(request)
    const session = token && store.session(secretDigest(token))
    return token && session ? { ...session, csrfToken: secretDigest('csrf:' + token) } : undefined
  }

  function requireSession(request: FastifyRequest) {
    const session = principal(request)
    if (!session) throw unauthorized()
    if (request.method !== 'GET') {
      const header = request.headers['x-forkette-csrf']
      if (typeof header !== 'string' || !equalSecret(header, session.csrfToken)) throw forbidden()
    }
    return session
  }

  function device(id: string) {
    const device = store.device(id)
    if (!device) throw missing()
    return device
  }

  function hostData(device: Device): Host {
    return {
      id: device.id,
      name: device.name,
      online: agents.online(device.id),
      lastContact: new Date(device.last_contact).toISOString(),
      capabilities: [...capabilities, ...agents.reads(device.id)],
    }
  }

  function registered(target: Target) {
    device(target.host)
    if (!store.registered(target)) throw missing()
    return target
  }

  function track(reply: FastifyReply, sessionId: string, target?: Target) {
    const controller = new AbortController()
    const work = { sessionId, controller, target }
    const cancel = () => controller.abort(offline())
    reply.raw.once('close', cancel)
    active.add(work)
    if (reply.raw.destroyed) cancel()
    return {
      signal: controller.signal,
      release() {
        active.delete(work)
        reply.raw.off('close', cancel)
      },
    }
  }

  function cancelSession(sessionId: string) {
    for (const work of active) {
      if (work.sessionId === sessionId) work.controller.abort(unauthorized())
    }
  }
  const sweep = setInterval(() => {
    for (const id of new Set([...active].map((work) => work.sessionId))) {
      if (!store.session(id)) cancelSession(id)
    }
  }, 1000)
  sweep.unref()

  async function requestAgent<T extends keyof AgentInputs>(
    reply: FastifyReply,
    sessionId: string,
    host: string,
    operation: T,
    input: AgentInputs[T],
    target?: Target,
  ) {
    const work = track(reply, sessionId, target)
    try {
      const response = await agents.request(host, operation, input, sessionId, work.signal)
      work.signal.throwIfAborted()
      if (!store.session(sessionId)) throw unauthorized()
      device(host)
      if (target) registered(target)
      if (response.status === 200) return response.body
      const issue = agentIssue.safeParse(response.body)
      if (!publicFailures.has(response.status) || !issue.success) throw agentError()
      const { code, message, retryable } = issue.data.error
      throw new GatewayError(response.status, code, message, retryable)
    } finally {
      work.release()
    }
  }

  async function changeRegistration<T>(host: string, change: () => Promise<T>) {
    if (registering.has(host)) throw busy()
    registering.add(host)
    try {
      return await change()
    } finally {
      registering.delete(host)
    }
  }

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
      request.headers['x-forkette'] !== '1' ||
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
  if (options.frontend) web.register(serveStatic, { root: options.frontend })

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
      cancelSession(old)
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
    cancelSession(session.id)
    reply.header('Set-Cookie', `${cookieName}=; Max-Age=0; ${cookieAttributes}`)
    return envelope(sessionData(null))
  })
  web.post(api + '/session/activity', async (request) => {
    const session = requireSession(request)
    empty.parse(request.body ?? {})
    store.touch(session.id)
    return envelope({})
  })

  web.post(api + '/pairings', async (request) => {
    const session = requireSession(request)
    empty.parse(request.body ?? {})
    const code = randomBytes(12).toString('hex')
    const expires = Date.now() + pairingMs
    if (!store.createPairing(secretDigest(code), session.userId, expires)) throw limited()
    store.touch(session.id)
    return envelope({
      code,
      expiresAt: new Date(expires).toISOString(),
      gateway: url.origin,
      fingerprint: certificates.fingerprint,
    })
  })
  web.post(api + '/pair', async (request) => {
    if (!pairAttempt(request.ip)) throw limited()
    const version = z.object({ version: z.number() }).safeParse(request.body)
    if (version.success && version.data.version !== agentProtocolVersion)
      throw new GatewayError(
        426,
        'PROTOCOL_VERSION',
        'This gateway requires agent protocol version 1.',
      )
    const input = pairInputSchema.parse(request.body)
    const code = secretDigest(input.code)
    const denied = new GatewayError(
      403,
      'PAIRING_INVALID',
      'This pairing code is invalid or expired.',
    )
    if (!store.validPairing(code)) throw denied
    if (signInFlight >= 4) throw busy()
    const hostId = randomUUID()
    signInFlight++
    try {
      const signed = await certificates.signClient(hostId, input.csr).catch(() => {
        throw invalid()
      })
      if (replyAbandoned(request)) throw offline()
      if (!store.enroll(code, { id: hostId, name: input.name, serial: signed.serial })) throw denied
      console.info('Enrolled Forkette host', hostId)
      return { hostId, certificate: signed.certificate, agentUrl }
    } finally {
      signInFlight--
    }
  })

  web.get(api + '/clone-groups', async (request) => {
    const session = requireSession(request)
    empty.parse(request.query)
    return envelope(store.cloneGroups(session.userId))
  })
  web.put(api + '/clone-groups', async (request) => {
    const session = requireSession(request)
    empty.parse(request.query)
    const groups = store.saveCloneGroups(session.userId, request.body)
    store.touch(session.id)
    return envelope(groups)
  })

  web.get(api + '/hosts', async (request) => {
    requireSession(request)
    empty.parse(request.query)
    return envelope(store.devices().map(hostData))
  })
  web.patch(hostPath, async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const { name } = z.strictObject({ name: hostNameSchema }).parse(request.body)
    device(host)
    store.rename(host, name)
    store.touch(session.id)
    return envelope(hostData(device(host)))
  })
  web.delete(hostPath, async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    empty.parse(request.body ?? {})
    device(host)
    store.revokeHost(host)
    agents.revoke(host)
    store.touch(session.id)
    console.info('Revoked Forkette host', host)
    return envelope({})
  })
  web.get(hostPath + '/repositories', async (request) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const query = inventoryQuery.parse(request.query)
    device(host)
    const items = store.inventory(host)
    const inventory = secretDigest(JSON.stringify(items))
    const cursor = query.cursor && cursors.get(query.cursor)
    const now = Date.now()
    if (
      query.cursor &&
      (!cursor ||
        cursor.scope !== session.id ||
        cursor.host !== host ||
        cursor.expires <= now ||
        cursor.limit !== query.limit ||
        cursor.inventory !== inventory)
    )
      throw expiredCursor()
    const offset = cursor ? cursor.offset : 0
    const next = offset + query.limit
    const nextCursor = next < items.length ? opaqueToken() : null
    if (nextCursor) {
      if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
      cursors.set(nextCursor, {
        scope: session.id,
        host,
        limit: query.limit,
        inventory,
        offset: next,
        expires: now + pairingMs,
      })
    }
    return envelope({ items: items.slice(offset, next), nextCursor })
  })

  web.get(hostPath + '/locations', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    empty.parse(request.query)
    const locations = locationsSchema.safeParse(
      await requestAgent(reply, session.id, host, 'roots', {}),
    )
    if (!locations.success) throw agentError()
    return envelope(locations.data)
  })
  web.post(hostPath + '/browse', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = browseInputSchema.parse(request.body)
    store.touch(session.id)
    const directory = directorySchema.safeParse(
      await requestAgent(reply, session.id, host, 'browse', input),
    )
    if (!directory.success) throw agentError()
    return envelope(directory.data)
  })
  web.post(hostPath + '/inspect', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = inspectInputSchema.parse(request.body)
    store.touch(session.id)
    const inspection = inspectionSchema.safeParse(
      await requestAgent(reply, session.id, host, 'inspect', input),
    )
    if (
      !inspection.success ||
      !targetParams.safeParse(inspection.data.checkout.target).success ||
      inspection.data.checkout.target.host !== host
    )
      throw agentError()
    return envelope(inspection.data)
  })
  web.post(hostPath + '/register', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const input = inspectInputSchema.parse(request.body)
    store.touch(session.id)
    return changeRegistration(host, async () => {
      const checkout = checkoutSchema.safeParse(
        await requestAgent(reply, session.id, host, 'add', input),
      )
      if (
        !checkout.success ||
        !targetParams.safeParse(checkout.data.target).success ||
        checkout.data.target.host !== host
      )
        throw agentError()
      store.register(checkout.data)
      return envelope(checkout.data)
    })
  })
  web.post(hostPath + '/forget', async (request, reply) => {
    const session = requireSession(request)
    const { host } = hostParams.parse(request.params)
    const { target } = forgetInputSchema.parse(request.body)
    if (target.host !== host) throw invalid()
    targetParams.parse(target)
    store.touch(session.id)
    return changeRegistration(host, async () => {
      registered(target)
      await requestAgent(reply, session.id, host, 'forget', { target }, target)
      store.forget(target)
      for (const work of active) {
        if (work.target && sameTarget(work.target, target)) work.controller.abort(missing())
      }
      agents.forget(target)
      return envelope({})
    })
  })

  for (const resource of Object.keys(readRoutes) as ReadResource[]) {
    web.get(targetPath + readRoutes[resource], async (request, reply) => {
      const session = requireSession(request)
      const target = registered(targetParams.parse(request.params))
      const oid =
        resource === 'commit' || resource === 'commitChanges'
          ? oidSchema.parse((request.params as { oid: string }).oid)
          : undefined
      const queryIndex = request.url.indexOf('?')
      const query = queryIndex < 0 ? '' : request.url.slice(queryIndex)
      if (query.length > 4096 || /[\r\n#]/.test(query)) throw invalid()
      const answer = await requestAgent(
        reply,
        session.id,
        target.host,
        'read',
        { target, resource, query, oid },
        target,
      )
      const result = envelopeSchema(resources[resource]).safeParse(answer)
      if (!result.success || !result.data.target || !sameTarget(result.data.target, target))
        throw agentError()
      return result.data
    })
  }
  web.get(targetPath + '/events', async (request, reply) => {
    const session = requireSession(request)
    empty.parse(request.query)
    const target = registered(targetParams.parse(request.params))
    const lastId = request.headers['last-event-id']
    if (
      lastId !== undefined &&
      (typeof lastId !== 'string' || !/^[a-f0-9-]{36}:\d{1,16}$/.test(lastId))
    )
      throw invalid()
    const work = track(reply, session.id, target)
    const response = reply.raw
    const write = (data: string) => {
      if (!response.destroyed && !response.write(data)) response.destroy()
    }
    const end = () => response.destroy()
    let unsubscribe: () => void
    try {
      unsubscribe = agents.subscribe(
        {
          target,
          end,
          frame(frame) {
            if (frame.event === 'watch') write(`event: watch\ndata: ${frame.data.mode}\n\n`)
            else
              write(
                `id: ${eventId(frame.data)}\nevent: invalidation\ndata: ${JSON.stringify(frame.data)}\n\n`,
              )
          },
        },
        typeof lastId === 'string' ? lastId : undefined,
      )
    } catch (error) {
      work.release()
      throw error
    }
    work.signal.addEventListener('abort', end, { once: true })
    response.once('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
      work.release()
    })
    const heartbeat = setInterval(() => write(': heartbeat\n\n'), 15_000)
    heartbeat.unref()
    if (work.signal.aborted) return end()
    reply.hijack()
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    })
    write(': connected\n\n')
  })

  let stop: Promise<void> | undefined
  return {
    caPath: certificates.caPath,
    fingerprint: certificates.fingerprint,
    async listen() {
      await new Promise<void>((ok, fail) => {
        agents.https.once('error', fail)
        agents.https.listen(options.agentListenPort ?? agentPort, bind, () => {
          agents.https.off('error', fail)
          ok()
        })
      })
      const webAddress = await web.listen({ host: bind, port: webPort })
      return { webAddress, agentAddress: agents.https.address(), url: url.origin, agentUrl }
    },
    close() {
      return (stop ??= (async () => {
        clearInterval(sweep)
        for (const work of active) work.controller.abort(offline())
        await Promise.all([agents.close(), web.close()])
        store.close()
      })())
    },
  }
}

function replyAbandoned(request: FastifyRequest) {
  return request.raw.aborted || request.raw.socket.destroyed
}
