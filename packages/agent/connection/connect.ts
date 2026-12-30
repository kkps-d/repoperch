import WebSocket, { type RawData } from 'ws'
import {
  agentMessageLimit,
  optionalAgentReads,
  agentProtocolVersion,
  gatewayMessageSchema,
} from '@repoperch/contracts'
import type { createAgentService } from '../service.ts'
import type { Identity } from '../identity/enrollment.ts'
import { createRenewal } from '../identity/renewal.ts'
import { createRequests } from './requests.ts'
import { requestTimeout, sender } from './transport.ts'

export function attach(
  identity: Identity,
  directory: string,
  service: Awaited<ReturnType<typeof createAgentService>>,
  log: (message: string) => void,
  stop?: AbortSignal,
) {
  return new Promise<{ connected: boolean; identity: Identity }>((resolve) => {
    const socket = new WebSocket(identity.agentUrl, {
      // Advertise optional v1 reads on the authenticated upgrade. Older gateways ignore this.
      headers: {
        'X-RepoPerch-Reads': 'clones',
        ...Object.fromEntries(optionalAgentReads.map((read) => ['X-RepoPerch-' + read, '1'])),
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

    const send = sender(socket)
    const renewal = createRenewal(identity, directory, send, () => socket.terminate(), log)
    const requests = createRequests(service, send)

    function receive(raw: RawData, binary: boolean) {
      let data: unknown
      try {
        if (binary) throw new Error('Binary messages are unavailable.')
        data = JSON.parse(raw.toString())
      } catch {
        socket.close(1008, 'Invalid agent protocol message')
        return
      }
      if (ready && renewal.renewalResponse(data)) return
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
        renewal.renew()
        return
      }

      if (!requests.receive(message)) socket.close(1008, 'Duplicate agent request ID')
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
      renewal.renew()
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
      clearInterval(heartbeat)
      stop?.removeEventListener('abort', shutdown)
      requests.close()
      if (reason.length) log(`Gateway closed the agent connection (${code}). ${reason.toString()}`)
      void renewal.close().then((identity) => resolve({ connected: ready, identity }))
    })
    if (stop?.aborted) shutdown()
  })
}
