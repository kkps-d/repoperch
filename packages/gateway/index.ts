import { resolve } from 'node:path'
import { createAgentListener } from './agents/listener.ts'
import { gatewayCertificates, publicAddress } from './auth/certificates.ts'
import { openStore } from './storage/store.ts'
import { createWeb } from './http/web.ts'
import { createContext } from './http/context.ts'
import { sessionRoutes } from './http/sessions.ts'
import { pairingRoutes } from './http/pairing.ts'
import { cloneGroupRoutes } from './http/clone-groups.ts'
import { hostRoutes } from './http/hosts.ts'
import { discoveryRoutes } from './http/discovery.ts'
import { readRoutesForGateway } from './http/reads.ts'
import { eventRoutes } from './http/events.ts'

type Options = {
  directory: string
  publicUrl: string
  bind?: string
  webPort?: number
  agentPort?: number
  agentListenPort?: number
  frontend?: string
}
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

  const web = createWeb(certificates, url, options.frontend)
  const context = createContext(web, store, agents)
  const agentUrl = `wss://${url.hostname}:${agentPort}/agent`

  sessionRoutes(context)
  pairingRoutes(context, url, certificates, agentUrl)
  cloneGroupRoutes(context)
  hostRoutes(context)
  discoveryRoutes(context)
  readRoutesForGateway(context)
  eventRoutes(context)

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
        context.work.close()
        await Promise.all([agents.close(), web.close()])
        store.close()
      })())
    },
  }
}
