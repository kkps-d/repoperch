import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket, { type RawData } from 'ws'
import {
  agentMessageLimit,
  optionalAgentReads,
  agentMessageSchema,
  agentProtocolVersion,
  gatewayMessageSchema,
  type AgentMessage,
} from '@forkette/contracts'
import { ReadError } from '../server/git.ts'
import { createAgentService } from './discovery.ts'
import {
  certificateRequest,
  loadIdentity,
  updateCertificate,
  validateCertificate,
} from './enrollment.ts'
import { statePath } from './state.ts'

export { pairAgent, relocateAgent } from './enrollment.ts'

type Identity = Awaited<ReturnType<typeof loadIdentity>>
type Service = Awaited<ReturnType<typeof createAgentService>>
type Options = {
  stateDirectory: string
  signal?: AbortSignal
  log?: (message: string) => void
}

const renewBefore = 7 * 24 * 60 * 60_000
const maxTasks = 64
const requestTimeout = 15_000

function issue(id: string, error: unknown): AgentMessage {
  const known = error instanceof ReadError
  return {
    type: 'result',
    id,
    status: known ? error.status : 503,
    body: {
      error: {
        code: known ? error.code : 'HOST_OFFLINE',
        message: known ? error.message : 'The agent could not complete this request.',
        retryable: known ? error.retryable : true,
        requestId: id,
      },
    },
  }
}

function attach(
  identity: Identity,
  directory: string,
  service: Service,
  log: NonNullable<Options['log']>,
  stop?: AbortSignal,
) {
  return new Promise<{ connected: boolean; identity: Identity }>((resolve) => {
    const socket = new WebSocket(identity.agentUrl, {
      // Advertise optional v1 reads on the authenticated upgrade. Older gateways ignore this.
      headers: {
        'X-Forkette-Reads': 'clones',
        ...Object.fromEntries(optionalAgentReads.map((read) => ['X-Forkette-' + read, '1'])),
      },
      ca: identity.issuer,
      cert: identity.certificate,
      key: identity.key,
      rejectUnauthorized: true,
      maxPayload: agentMessageLimit,
      perMessageDeflate: false,
      handshakeTimeout: 10_000,
    })
    let ready = false
    let alive = true
    let renewed = identity
    let writing: Promise<void> | undefined
    let renewalId: string | undefined
    let renewalTimer: ReturnType<typeof setTimeout> | undefined
    const validTo = validateCertificate(identity, false).validToDate.getTime()
    const tasks = new Map<string, AbortController>()
    const subscriptions = new Map<string, AbortController>()

    function send(message: AgentMessage) {
      if (socket.readyState !== WebSocket.OPEN) return
      let payload = JSON.stringify(message)
      if (Buffer.byteLength(payload) > agentMessageLimit) {
        if (message.type !== 'result') {
          socket.terminate()
          return
        }
        payload = JSON.stringify(
          issue(
            message.id,
            new ReadError(422, 'UNSUPPORTED', 'The response exceeds the agent response limit.'),
          ),
        )
      }
      if (socket.bufferedAmount + Buffer.byteLength(payload) > 2 * agentMessageLimit) {
        socket.terminate()
        return
      }
      socket.send(payload, (error) => {
        if (error) socket.terminate()
      })
    }

    function renew() {
      if (renewalId || !ready || validTo - Date.now() > renewBefore) return
      renewalId = randomUUID()
      renewalTimer = setTimeout(() => socket.terminate(), requestTimeout)
      send({
        type: 'renew',
        id: renewalId,
        csr: certificateRequest(identity.key),
      })
    }

    function renewalResponse(data: unknown) {
      if (!renewalId || writing) return false
      const parsed = agentMessageSchema.safeParse(data)
      if (!parsed.success || parsed.data.type !== 'result' || parsed.data.id !== renewalId)
        return false
      const { body, status } = parsed.data
      clearTimeout(renewalTimer)
      if (
        status === 200 &&
        body &&
        typeof body === 'object' &&
        'certificate' in body &&
        typeof body.certificate === 'string'
      ) {
        writing = updateCertificate(directory, identity, body.certificate)
          .then((next) => {
            renewed = next
            log('Agent certificate renewed.')
          })
          .catch(() => {
            log('Agent certificate renewal could not be saved.')
          })
          .finally(() => socket.terminate())
      } else {
        log('Gateway rejected agent certificate renewal.')
      }
      return true
    }

    function receive(raw: RawData, binary: boolean) {
      let data: unknown
      try {
        if (binary) throw new Error('Binary messages are unavailable.')
        data = JSON.parse(raw.toString())
      } catch {
        socket.close(1008, 'Invalid agent protocol message')
        return
      }
      if (ready && renewalResponse(data)) return
      const parsed = gatewayMessageSchema.safeParse(data)
      if (!parsed.success || (!ready && parsed.data.type !== 'ready')) {
        log('The gateway and agent could not agree on a protocol version.')
        socket.close(1008, 'Incompatible agent protocol')
        return
      }
      const message = parsed.data
      if (message.type === 'ready') {
        if (ready) return
        ready = true
        clearTimeout(welcome)
        log('Connected to the gateway.')
        renew()
        return
      }
      const id = message.id
      if (message.type === 'cancel') {
        tasks.get(id)?.abort()
        subscriptions.get(id)?.abort()
        return
      }
      if (tasks.has(id) || subscriptions.has(id)) {
        socket.close(1008, 'Duplicate agent request ID')
        return
      }
      const controller = new AbortController()
      const active = message.type === 'subscribe' ? subscriptions : tasks
      if (active.size >= maxTasks) {
        if (message.type === 'subscribe') send({ type: 'end', id })
        else send(issue(id, new ReadError(409, 'BUSY', 'All agent workers are busy.', true)))
        return
      }
      active.set(id, controller)
      if (message.type === 'subscribe') {
        const finish = () => {
          if (active.delete(id) && !controller.signal.aborted) send({ type: 'end', id })
        }
        const deadline = setTimeout(() => {
          finish()
          controller.abort()
        }, requestTimeout)
        void service
          .subscribe(
            message.target,
            {
              send(frame) {
                if (!controller.signal.aborted) send({ type: 'event', id, frame })
              },
              end: finish,
            },
            message.lastEventId,
            controller.signal,
          )
          .then((unsubscribe) => {
            if (controller.signal.aborted) {
              unsubscribe()
              finish()
            } else
              controller.signal.addEventListener(
                'abort',
                () => {
                  unsubscribe()
                  finish()
                },
                { once: true },
              )
          }, finish)
          .finally(() => clearTimeout(deadline))
        return
      }
      const deadline = setTimeout(() => {
        if (!controller.signal.aborted)
          send(issue(id, new ReadError(504, 'READ_TIMEOUT', 'The agent request timed out.', true)))
        controller.abort()
      }, requestTimeout)
      void service
        .dispatch(message, controller.signal)
        .then(
          ({ status, body }) => {
            if (!controller.signal.aborted)
              send({
                type: 'result',
                id,
                status,
                body: body as Extract<AgentMessage, { type: 'result' }>['body'],
              })
          },
          (error: unknown) => {
            if (!controller.signal.aborted) send(issue(id, error))
          },
        )
        .finally(() => {
          clearTimeout(deadline)
          active.delete(id)
        })
    }

    const welcome = setTimeout(() => socket.terminate(), requestTimeout)
    const heartbeat = setInterval(() => {
      if (!ready) return
      if (!alive) {
        socket.terminate()
        return
      }
      alive = false
      socket.ping()
      renew()
    }, 20_000)
    const shutdown = () => socket.terminate()
    stop?.addEventListener('abort', shutdown, { once: true })
    socket.on('open', () =>
      send({
        type: 'hello',
        version: agentProtocolVersion,
        inventory: service.inventory(),
      }),
    )
    socket.on('message', receive)
    socket.on('pong', () => {
      alive = true
    })
    socket.on('error', (error) => log(`Agent connection error. ${error.message}`))
    socket.once('close', (code, reason) => {
      clearTimeout(welcome)
      clearTimeout(renewalTimer)
      clearInterval(heartbeat)
      stop?.removeEventListener('abort', shutdown)
      for (const controller of [...tasks.values(), ...subscriptions.values()]) controller.abort()
      tasks.clear()
      subscriptions.clear()
      if (reason.length) log(`Gateway closed the agent connection (${code}). ${reason.toString()}`)
      void Promise.resolve(writing).then(() => resolve({ connected: ready, identity: renewed }))
    })
    if (stop?.aborted) shutdown()
  })
}

export async function runAgent(options: Options) {
  options.signal?.throwIfAborted()
  const directory = await statePath(options.stateDirectory)
  let identity = await loadIdentity(directory)
  const service = await createAgentService(directory, identity.hostId)
  const log = options.log ?? (() => {})
  let backoff = 500
  try {
    while (!options.signal?.aborted) {
      const result = await attach(identity, directory, service, log, options.signal)
      if (result.identity !== identity || result.connected) backoff = 500
      identity = result.identity
      if (options.signal?.aborted) break
      await delay(backoff + Math.random() * backoff, undefined, {
        signal: options.signal,
      }).catch((error: unknown) => {
        if (!options.signal?.aborted) throw error
      })
      backoff = Math.min(30_000, backoff * 2)
    }
  } finally {
    await service.close()
  }
}
