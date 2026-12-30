import { randomBytes, randomUUID } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import { z } from 'zod'
import { agentProtocolVersion, pairInputSchema } from '@repoperch/contracts'
import { attemptLimit } from '../auth/password.ts'
import type { Certificates } from '../auth/certificates.ts'
import { busy, GatewayError, invalid, limited, offline } from '../problems.ts'
import { pairingMs, secretDigest } from '../storage/store.ts'
import { api, empty, envelope } from './paths.ts'
import type { RouteContext } from './context.ts'

export function pairingRoutes(
  { web, store, requireSession }: RouteContext,
  url: URL,
  certificates: Certificates,
  agentUrl: string,
) {
  const pairAttempt = attemptLimit(8, 40, 60_000)
  let signInFlight = 0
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
      console.info('Enrolled RepoPerch host', hostId)
      return { hostId, certificate: signed.certificate, agentUrl }
    } finally {
      signInFlight--
    }
  })
}
function replyAbandoned(request: FastifyRequest) {
  return request.raw.aborted || request.raw.socket.destroyed
}
