import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  timingSafeEqual,
  X509Certificate,
} from 'node:crypto'
import { request } from 'node:https'
import { isIP } from 'node:net'
import { hostname } from 'node:os'
import { z } from 'zod'
import WebSocket from 'ws'
import { agentProtocolVersion, enrollmentSchema, pairInputSchema } from '@repoperch/contracts'
import { readState, statePath, writeState } from '@repoperch/discovery'

const identitySchema = enrollmentSchema.extend({
  issuer: z.string(),
  key: z.string(),
})
export type Identity = z.infer<typeof identitySchema>
const identityFile = 'identity.json'
const maximumEnrollmentBytes = 65536

function encoded(tag: number, ...parts: Buffer[]) {
  const content = Buffer.concat(parts)
  if (content.length < 128) return Buffer.concat([Buffer.from([tag, content.length]), content])
  const size: number[] = []
  for (let n = content.length; n > 0; n >>= 8) size.unshift(n & 255)
  return Buffer.concat([Buffer.from([tag, 128 + size.length, ...size]), content])
}

export function certificateRequest(keyPem: string) {
  const key = createPrivateKey(keyPem)
  const publicKey = createPublicKey(key).export({
    type: 'spki',
    format: 'der',
  })
  // PKCS#10 version 0, empty subject and no requested attributes. The issuer sets the subject.
  const info = encoded(0x30, Buffer.from('0201003000', 'hex'), publicKey, encoded(0xa0))
  const signature = sign('sha256', info, key)
  const algorithm = Buffer.from('300a06082a8648ce3d040302', 'hex') // ecdsa-with-SHA256
  const der = encoded(0x30, info, algorithm, encoded(0x03, Buffer.from([0]), signature))
  const pem = der
    .toString('base64')
    .match(/.{1,64}/g)!
    .join('\n')
  return `-----BEGIN CERTIFICATE REQUEST-----\n${pem}\n-----END CERTIFICATE REQUEST-----\n`
}

function ipEndpoint(value: string, protocol: string, pathname: string) {
  const url = new URL(value)
  const ip = url.hostname.replace(/^\[|\]$/g, '')
  if (
    url.protocol !== protocol ||
    !isIP(ip) ||
    url.pathname !== pathname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Enter the gateway IP address using the expected secure URL.')
  }
  return url
}

function fetchEnrollment(url: URL, ca: string | undefined, body?: string) {
  return new Promise<string>((resolve, reject) => {
    const req = request(
      url,
      {
        // Bootstrap downloads only the public CA. Every request carrying a secret verifies TLS.
        rejectUnauthorized: ca !== undefined,
        ca,
        method: body === undefined ? 'GET' : 'POST',
        headers:
          body === undefined
            ? undefined
            : {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
              },
        agent: false,
      },
      (response) => {
        response.on('error', reject)
        if (response.statusCode !== 200 && response.statusCode !== 201) {
          reject(new Error(`Gateway enrollment returned HTTP ${response.statusCode}.`))
          response.destroy()
          return
        }
        const chunks: Buffer[] = []
        let count = 0
        response.on('data', (chunk: Buffer) => {
          count += chunk.length
          if (count > maximumEnrollmentBytes)
            req.destroy(new Error('Enrollment response is too large.'))
          else chunks.push(chunk)
        })
        response.on('end', () => resolve(Buffer.concat(chunks).toString()))
      },
    )
    const deadline = setTimeout(
      () => req.destroy(new Error('Gateway enrollment timed out.')),
      10_000,
    )
    req.on('error', reject)
    req.on('close', () => clearTimeout(deadline))
    req.end(body)
  })
}

export function validateCertificate(identity: Identity, requireCurrent = true) {
  const issuer = new X509Certificate(identity.issuer)
  const certificate = new X509Certificate(identity.certificate)
  if (
    !issuer.ca ||
    certificate.ca ||
    !certificate.checkIssued(issuer) ||
    !certificate.verify(issuer.publicKey) ||
    !certificate.checkPrivateKey(createPrivateKey(identity.key)) ||
    certificate.subject !== 'CN=' + identity.hostId ||
    (requireCurrent &&
      (certificate.validFromDate.getTime() > Date.now() ||
        certificate.validToDate.getTime() <= Date.now()))
  ) {
    throw new Error('The gateway provided an invalid agent certificate.')
  }
  return certificate
}

export async function loadIdentity(directory: string) {
  const identity = await readState(directory, identityFile, identitySchema)
  if (!identity) throw new Error('Pair the agent with a gateway before starting it.')
  ipEndpoint(identity.agentUrl, 'wss:', '/agent')
  validateCertificate(identity, false)
  return identity
}

export async function updateCertificate(
  directory: string,
  identity: Identity,
  certificate: string,
) {
  const next = { ...identity, certificate }
  if (validateCertificate(next).validToDate <= validateCertificate(identity, false).validToDate)
    throw new Error('The renewed agent certificate did not extend its expiration.')
  await writeState(directory, identityFile, next)
  return next
}

export async function relocateAgent(options: { stateDirectory: string; gateway: string }) {
  const directory = await statePath(options.stateDirectory)
  const identity = await loadIdentity(directory)
  const gateway = ipEndpoint(options.gateway, 'https:', '/')
  const issuer = new X509Certificate(identity.issuer)
  const ca = new X509Certificate(
    await fetchEnrollment(new URL('/ca.crt', gateway), identity.issuer),
  )
  if (ca.fingerprint256 !== issuer.fingerprint256)
    throw new Error('The new gateway endpoint uses a different issuer.')

  // Relocating an IP preserves the existing agent port and client identity.
  const endpoint = new URL(identity.agentUrl)
  endpoint.hostname = gateway.hostname
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(endpoint, {
      ca: identity.issuer,
      cert: identity.certificate,
      key: identity.key,
      rejectUnauthorized: true,
      handshakeTimeout: 10_000,
      perMessageDeflate: false,
    })
    socket.once('error', reject)
    socket.once('open', () => {
      // The upgrade verifies the enrolled client without replacing its active agent channel.
      socket.terminate()
      resolve()
    })
  })
  const current = await loadIdentity(directory)
  if (current.agentUrl !== identity.agentUrl || current.certificate !== identity.certificate)
    throw new Error('Agent state changed during relocation. Stop the agent and retry.')
  await writeState(directory, identityFile, { ...identity, agentUrl: endpoint.href })
}

export async function pairAgent(options: {
  stateDirectory: string
  gateway: string
  fingerprint: string
  code: string
  name?: string
}) {
  const directory = await statePath(options.stateDirectory)
  if (await readState(directory, identityFile, identitySchema))
    throw new Error('The state directory already contains an enrolled agent.')
  const gateway = ipEndpoint(options.gateway, 'https:', '/')
  const fingerprint = options.fingerprint.trim().replace(/:/g, '')
  if (!/^[a-f0-9]{64}$/i.test(fingerprint)) throw new Error('Enter a SHA-256 issuer fingerprint.')
  const candidate = new X509Certificate(
    await fetchEnrollment(new URL('/ca.crt', gateway), undefined),
  )
  if (
    !candidate.ca ||
    !timingSafeEqual(
      Buffer.from(candidate.fingerprint256.replace(/:/g, ''), 'hex'),
      Buffer.from(fingerprint, 'hex'),
    )
  ) {
    throw new Error('The gateway issuer fingerprint differs from the fingerprint entered.')
  }
  const issuer = candidate.toString()
  const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString()
  const input = pairInputSchema.parse({
    version: agentProtocolVersion,
    name: options.name ?? hostname(),
    code: options.code.trim(),
    csr: certificateRequest(key),
  })
  const response = await fetchEnrollment(
    new URL('/api/v1/pair', gateway),
    issuer,
    JSON.stringify(input),
  )
  const identity = {
    ...enrollmentSchema.parse(JSON.parse(response)),
    issuer,
    key,
  }
  if (ipEndpoint(identity.agentUrl, 'wss:', '/agent').hostname !== gateway.hostname)
    throw new Error('The agent channel points to a different gateway IP.')
  validateCertificate(identity)
  await writeState(directory, identityFile, identity, true)
  return { hostId: identity.hostId }
}
