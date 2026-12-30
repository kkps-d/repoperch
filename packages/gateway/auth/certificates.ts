import { execFile, execFileSync } from 'node:child_process'
import { randomBytes, X509Certificate } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'

const runAsync = promisify(execFile)
const opensslOptions = { windowsHide: true, timeout: 10_000, maxBuffer: 32 * 1024 }
const programFiles = process.env.ProgramFiles ?? 'C:/Program Files'
const windowsOpenSSL = [
  join(programFiles, 'OpenSSL-Win64/bin/openssl.exe'),
  join(programFiles, 'Git/usr/bin/openssl.exe'),
]
const implementation =
  process.env.REPOPERCH_OPENSSL ??
  (process.platform === 'win32' ? windowsOpenSSL.find(existsSync) : undefined) ??
  'openssl'

export const days = (n: number) => n * 24 * 60 * 60 * 1000
const serial = () => '0x' + randomBytes(16).toString('hex')
const certText = (bundle: string) =>
  bundle.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0] + '\n'
const keyText = (bundle: string) =>
  bundle.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/)?.[0] + '\n'

export function publicAddress(value: string) {
  const url = new URL(value)
  const ip = url.hostname.replace(/^\[|\]$/g, '')
  if (
    url.protocol !== 'https:' ||
    !isIP(ip) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('REPOPERCH_PUBLIC_URL must be an HTTPS origin with an IP address.')
  return { url, ip }
}

export function gatewayCertificates(directory: string, address: ReturnType<typeof publicAddress>) {
  const tls = join(directory, 'tls')
  mkdirSync(tls, { recursive: true, mode: 0o700 })
  const caPath = join(tls, 'ca.crt')
  const issuer = join(tls, 'issuer.pem')
  const run = (...args: string[]) =>
    execFileSync(implementation, args, { ...opensslOptions, stdio: 'pipe' })
  function withTemporary<T>(operation: (path: string) => T) {
    const temp = mkdtempSync(join(tls, 'cert-'))
    try {
      return operation(temp)
    } finally {
      rmSync(temp, { force: true, recursive: true })
    }
  }
  if (!existsSync(issuer)) {
    if (existsSync(caPath)) throw new Error('The RepoPerch CA signing key is missing.')
    withTemporary((temp) => {
      const key = join(temp, 'key.pem')
      const cert = join(temp, 'cert.pem')
      const bundle = join(temp, 'issuer.pem')
      run(
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-sha256',
        '-days',
        '3650',
        '-set_serial',
        serial(),
        '-subj',
        '/CN=RepoPerch private CA',
        '-addext',
        'basicConstraints=critical,CA:TRUE,pathlen:0',
        '-addext',
        'keyUsage=critical,keyCertSign,cRLSign',
        '-keyout',
        key,
        '-out',
        cert,
      )
      writeFileSync(bundle, readFileSync(key, 'utf8') + readFileSync(cert, 'utf8'), { mode: 0o600 })
      renameSync(bundle, issuer)
    })
  }
  const ca = certText(readFileSync(issuer, 'utf8'))
  const caCertificate = new X509Certificate(ca)
  if (existsSync(caPath)) {
    if (new X509Certificate(readFileSync(caPath)).fingerprint256 !== caCertificate.fingerprint256)
      throw new Error('The RepoPerch CA certificate does not match its signing key.')
  } else {
    withTemporary((temp) => {
      const file = join(temp, 'ca.crt')
      writeFileSync(file, ca, { mode: 0o644 })
      renameSync(file, caPath)
    })
  }

  const serverPath = join(tls, 'server.pem')
  let server = existsSync(serverPath) ? readFileSync(serverPath, 'utf8') : ''
  const current = server ? new X509Certificate(certText(server)) : null
  if (
    !current?.checkIP(address.ip) ||
    !current.verify(caCertificate.publicKey) ||
    Date.parse(current.validTo) < Date.now() + days(14)
  ) {
    server = withTemporary((temp) => {
      const key = join(temp, 'key.pem')
      const csr = join(temp, 'request.pem')
      const cert = join(temp, 'cert.pem')
      const ext = join(temp, 'extensions.cnf')
      const bundle = join(temp, 'server.pem')
      writeFileSync(
        ext,
        `basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=IP:${address.ip}
`,
      )
      run(
        'req',
        '-new',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-subj',
        '/CN=RepoPerch gateway',
        '-keyout',
        key,
        '-out',
        csr,
      )
      run(
        'x509',
        '-req',
        '-in',
        csr,
        '-CA',
        caPath,
        '-CAkey',
        issuer,
        '-set_serial',
        serial(),
        '-days',
        '365',
        '-sha256',
        '-extfile',
        ext,
        '-out',
        cert,
      )
      const encoded = readFileSync(key, 'utf8') + readFileSync(cert, 'utf8')
      writeFileSync(bundle, encoded, { mode: 0o600 })
      renameSync(bundle, serverPath)
      return encoded
    })
  }

  return {
    ca,
    caPath,
    fingerprint: caCertificate.fingerprint256,
    server: { key: keyText(server), cert: certText(server), minVersion: 'TLSv1.2' as const },
    async signClient(id: string, request: string) {
      const temp = mkdtempSync(join(tls, 'client-'))
      try {
        const csr = join(temp, 'request.pem')
        const cert = join(temp, 'cert.pem')
        const ext = join(temp, 'extensions.cnf')
        writeFileSync(csr, request)
        writeFileSync(
          ext,
          'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n',
        )
        await runAsync(
          implementation,
          [
            'x509',
            '-req',
            '-in',
            csr,
            '-CA',
            caPath,
            '-CAkey',
            issuer,
            '-set_serial',
            serial(),
            '-subj',
            '/CN=' + id,
            '-days',
            '30',
            '-sha256',
            '-extfile',
            ext,
            '-out',
            cert,
          ],
          opensslOptions,
        )
        const certificate = readFileSync(cert, 'utf8')
        const signed = new X509Certificate(certificate)
        const { asymmetricKeyType: type, asymmetricKeyDetails: details } = signed.publicKey
        if (
          type !== 'ed25519' &&
          !(type === 'ec' && details?.namedCurve === 'prime256v1') &&
          !(type === 'rsa' && (details?.modulusLength ?? 0) >= 2048)
        )
          throw new Error('Unsupported device key.')
        return { certificate, serial: signed.serialNumber }
      } finally {
        rmSync(temp, { force: true, recursive: true })
      }
    },
  }
}

export type Certificates = ReturnType<typeof gatewayCertificates>
