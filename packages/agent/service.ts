import { createGitService } from '@repoperch/server'
import type { AgentRequest } from '@repoperch/contracts'
import { createDiscovery, localLocations } from '@repoperch/discovery'
export async function createAgentService(
  stateDirectory: string,
  hostId: string,
  volumes = localLocations(),
) {
  const server = await createGitService({
    hostId,
    repositories: [],
    scope: volumes.scope,
    exactSafeDirectory: true,
  })
  const discovery = await createDiscovery(server, stateDirectory, hostId, volumes)
  return {
    inventory: discovery.inventory,
    subscribe: server.subscribe,
    close: () => server.server.close(),
    async dispatch(request: AgentRequest, signal: AbortSignal) {
      const { scope } = request
      switch (request.operation) {
        case 'read':
          return server.read(request.input, signal, scope)
        case 'roots':
          return { status: 200, body: await discovery.locations(scope) }
        case 'browse':
          return {
            status: 200,
            body: await discovery.browse(scope, request.input, signal),
          }
        case 'inspect':
          return {
            status: 200,
            body: await discovery.inspect(scope, request.input.handle, signal),
          }
        case 'add':
          return {
            status: 200,
            body: await discovery.add(scope, request.input.handle, signal),
          }
        case 'forget':
          return {
            status: 200,
            body: await discovery.forget(request.input.target, signal),
          }
      }
    },
  }
}
