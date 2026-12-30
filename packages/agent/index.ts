import { setTimeout as delay } from 'node:timers/promises'
import { statePath } from '@repoperch/discovery'
import { createAgentService } from './service.ts'
import { loadIdentity } from './identity/enrollment.ts'
import { attach } from './connection/connect.ts'

export { pairAgent, relocateAgent } from './identity/enrollment.ts'

type Options = {
  stateDirectory: string
  signal?: AbortSignal
  log?: (message: string) => void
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
