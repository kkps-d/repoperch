import { get } from 'node:https'
import { checkServerIdentity } from 'node:tls'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const endpoint = new URL(process.env.REPOPERCH_PUBLIC_URL!)
const request = get(
  {
    hostname: '127.0.0.1',
    port: endpoint.port || 443,
    path: '/health',
    headers: { Host: endpoint.host },
    ca: readFileSync(join(process.env.REPOPERCH_DATA!, 'tls', 'ca.crt')),
    checkServerIdentity: (_, certificate) => checkServerIdentity(endpoint.hostname, certificate),
  },
  (response) => {
    response.resume()
    if (response.statusCode !== 200) process.exitCode = 1
  },
)
request.setTimeout(4000, () => request.destroy(new Error('Gateway unavailable')))
