import type { Target } from '@repoperch/contracts'
import type { createAgentListener } from '../agents/listener.ts'
import type { Store } from '../storage/store.ts'
import { missing } from '../problems.ts'
import { sessionAccess } from './sessions.ts'
import type { createWeb } from './web.ts'
import { createWork } from './work.ts'

export function createContext(
  web: ReturnType<typeof createWeb>,
  store: Store,
  agents: ReturnType<typeof createAgentListener>,
) {
  function device(id: string) {
    const device = store.device(id)
    if (!device) throw missing()
    return device
  }

  function registered(target: Target) {
    device(target.host)
    if (!store.registered(target)) throw missing()
    return target
  }

  return {
    web,
    store,
    agents,
    device,
    registered,
    ...sessionAccess(store),
    work: createWork(store, agents, device, registered),
  }
}
export type RouteContext = ReturnType<typeof createContext>
