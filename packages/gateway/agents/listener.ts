import { createServer } from 'node:https'
import type { TLSSocket } from 'node:tls'
import { WebSocket, WebSocketServer } from 'ws'
import {
  agentMessageLimit,
  optionalAgentReads,
  agentMessageSchema,
  agentProtocolVersion,
  type Target,
} from '@repoperch/contracts'
import { GatewayError, agentError, missing, offline } from '../problems.ts'
import type { Certificates } from '../auth/certificates.ts'
import type { Store } from '../storage/store.ts'
import { channel, type AgentInputs, type Subscription } from './channel.ts'

const helloTimeoutMs = 5000

export function createAgentListener(store: Store, certificates: Certificates) {
  const connections = new Map<string, ReturnType<typeof channel>>()
  const websocket = new WebSocketServer({
    noServer: true,
    maxPayload: agentMessageLimit,
    perMessageDeflate: false,
  })
  const https = createServer(
    { ...certificates.server, ca: certificates.ca, requestCert: true, rejectUnauthorized: true },
    (_, response) => {
      response.writeHead(404).end()
    },
  )
  https.on('upgrade', (request, socket, head) => {
    const tls = request.socket as TLSSocket
    const certificate = tls.getPeerX509Certificate()
    const host = /^CN=([a-f0-9-]{36})$/.exec(certificate?.subject ?? '')?.[1]
    const device = host && store.device(host)
    const accepted =
      device &&
      (certificate?.serialNumber === device.serial ||
        (device.previous_serial &&
          certificate?.serialNumber === device.previous_serial &&
          (device.previous_until ?? 0) > Date.now()))
    if (
      !tls.authorized ||
      !certificate ||
      !host ||
      !accepted ||
      request.url !== '/agent' ||
      request.headers.origin ||
      websocket.clients.size >= 512
    ) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }

    websocket.handleUpgrade(request, socket, head, (ws) => {
      const peer = channel(
        ws,
        request.headers['x-repoperch-reads'] === 'clones',
        optionalAgentReads.filter((read) => request.headers['x-repoperch-' + read] === '1'),
      )
      let ready = false
      let renewing = false
      let alive = true
      const hello = setTimeout(() => ws.close(1002, 'Expected protocol hello'), helloTimeoutMs)
      const heartbeat = setInterval(() => {
        if (!alive || Date.parse(certificate.validTo) <= Date.now()) return ws.terminate()
        alive = false
        ws.ping()
      }, 20_000)
      ws.on('pong', () => {
        alive = true
        if (connections.get(host) === peer) store.contact(host)
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => {
        clearTimeout(hello)
        clearInterval(heartbeat)
        if (connections.get(host) === peer) {
          connections.delete(host)
          store.contact(host)
        }
        peer.close()
      })
      ws.on('message', (bytes, binary) => {
        if (binary) return ws.close(1003, 'Expected JSON')
        let json: unknown
        try {
          json = JSON.parse(bytes.toString())
        } catch {
          return ws.close(1007, 'Invalid JSON')
        }
        // The WebSocket frame already bounds the JSON payload. The schema checks protocol and identity.
        try {
          const parsed = agentMessageSchema.safeParse(json)
          if (!parsed.success)
            return ws.close(1002, 'Unsupported agent protocol or invalid message')
          const message = parsed.data
          if (!ready) {
            if (
              message.type !== 'hello' ||
              !store.device(host) ||
              message.inventory.some((checkout) => checkout.target.host !== host)
            )
              return ws.close(1002, 'Invalid agent hello')
            ready = true
            clearTimeout(hello)
            for (const checkout of message.inventory) {
              if (store.registered(checkout.target)) store.register(checkout)
            }
            connections.get(host)?.close()
            connections.set(host, peer)
            store.contact(host)
            peer.send({ type: 'ready', version: agentProtocolVersion })
          } else if (message.type === 'hello') {
            ws.close(1002, 'Duplicate hello')
          } else if (message.type === 'renew') {
            if (renewing) {
              peer.send({ type: 'result', id: message.id, status: 429, body: {} })
              return
            }
            renewing = true
            void (async () => {
              try {
                const signed = await certificates.signClient(host, message.csr)
                if (connections.get(host) !== peer || ws.readyState !== WebSocket.OPEN) return
                const authorized = store.renew(host, certificate.serialNumber, signed.serial)
                peer.send({
                  type: 'result',
                  id: message.id,
                  status: authorized ? 200 : 403,
                  body: authorized ? { certificate: signed.certificate } : {},
                })
              } catch {
                if (ws.readyState === WebSocket.OPEN) {
                  try {
                    peer.send({ type: 'result', id: message.id, status: 400, body: {} })
                  } catch {
                    ws.terminate()
                  }
                }
              } finally {
                renewing = false
              }
            })()
          } else {
            if (connections.get(host) !== peer) return
            peer.receive(message)
          }
        } catch {
          peer.close(agentError())
        }
      })
    })
  })
  const agent = (host: string) => {
    if (!store.device(host)) throw missing()
    const connection = connections.get(host)
    if (!connection || connection.socket.readyState !== WebSocket.OPEN) throw offline()
    return connection
  }
  return {
    https,
    online(host: string) {
      return connections.get(host)?.socket.readyState === WebSocket.OPEN
    },
    reads(host: string) {
      return connections.get(host)?.reads ?? []
    },
    request<T extends keyof AgentInputs>(
      host: string,
      operation: T,
      input: AgentInputs[T],
      scope: string,
      signal: AbortSignal,
    ) {
      const connection = agent(host)
      if (
        operation === 'read' &&
        'resource' in input &&
        input.resource === 'avatars' &&
        !connection.reads.includes('avatars')
      )
        throw new GatewayError(422, 'UNSUPPORTED', 'Update this agent to look up avatars.')
      if (
        operation === 'read' &&
        'resource' in input &&
        input.resource === 'statistics' &&
        !connection.reads.includes('statistics')
      )
        throw new GatewayError(422, 'UNSUPPORTED', 'Update this agent to view statistics.')
      if (
        operation === 'read' &&
        'resource' in input &&
        (input.resource === 'compare' || input.resource === 'compare-working') &&
        !connection.reads.includes(input.resource)
      )
        throw new GatewayError(422, 'UNSUPPORTED', 'Update this agent to compare revisions.')
      if (
        operation === 'read' &&
        'resource' in input &&
        ['tree', 'blob', 'file-history', 'blame'].includes(input.resource) &&
        !connection.reads.includes('files')
      )
        throw new GatewayError(422, 'UNSUPPORTED', 'Update this agent to inspect revision files.')
      if (
        operation === 'read' &&
        'resource' in input &&
        input.resource === 'search' &&
        !connection.reads.includes('search')
      )
        throw new GatewayError(
          422,
          'UNSUPPORTED',
          'Update the agent on this host to search history.',
        )
      if (
        operation === 'read' &&
        'resource' in input &&
        input.resource === 'clones' &&
        !connection.clones
      )
        throw new GatewayError(
          422,
          'UNSUPPORTED',
          'Update the agent on this host to compare clones.',
        )
      return connection.request(operation, input, scope, signal)
    },
    subscribe(subscription: Subscription, lastEventId?: string) {
      return agent(subscription.target.host).subscribe(subscription, lastEventId)
    },
    forget(target: Target) {
      connections.get(target.host)?.forget(target)
    },
    revoke(host: string) {
      const connection = connections.get(host)
      connections.delete(host)
      connection?.close(missing())
    },
    close() {
      for (const ws of websocket.clients) ws.terminate()
      connections.clear()
      websocket.close()
      return new Promise<void>((resolve) => {
        https.close(() => resolve())
        https.closeAllConnections()
      })
    },
  }
}
