import { ReadError } from '@repoperch/discovery'
import type { GatewayMessage } from '@repoperch/contracts'
import type { createAgentService } from '../service.ts'
import { subscribe } from './subscriptions.ts'
import { issue, requestTimeout, type Send } from './transport.ts'

const maxTasks = 64

export function createRequests(
  service: Awaited<ReturnType<typeof createAgentService>>,
  send: Send,
) {
  const tasks = new Map<string, AbortController>()
  const subscriptions = new Map<string, AbortController>()

  function receive(message: Exclude<GatewayMessage, { type: 'ready' }>) {
    const id = message.id
    if (message.type === 'cancel') {
      tasks.get(id)?.abort()
      subscriptions.get(id)?.abort()
      return true
    }
    if (tasks.has(id) || subscriptions.has(id)) {
      return false
    }
    const controller = new AbortController()
    const active = message.type === 'subscribe' ? subscriptions : tasks
    if (active.size >= maxTasks) {
      if (message.type === 'subscribe') send({ type: 'end', id })
      else send(issue(id, new ReadError(409, 'BUSY', 'All agent workers are busy.', true)))
      return true
    }
    active.set(id, controller)
    if (message.type === 'subscribe') {
      subscribe(service, message, controller, send, () => active.delete(id))
      return true
    }
    const deadline = setTimeout(() => {
      if (!controller.signal.aborted)
        send(issue(id, new ReadError(504, 'READ_TIMEOUT', 'The agent request timed out.', true)))
      controller.abort()
    }, requestTimeout)
    void service
      .dispatch(message, controller.signal)
      .then(
        ({ status, body }) => {
          if (!controller.signal.aborted)
            send({
              type: 'result',
              id,
              status,
              body,
            })
        },
        (error: unknown) => {
          if (!controller.signal.aborted) send(issue(id, error))
        },
      )
      .finally(() => {
        clearTimeout(deadline)
        active.delete(id)
      })

    return true
  }
  return {
    receive,
    close() {
      for (const controller of [...tasks.values(), ...subscriptions.values()]) controller.abort()
      tasks.clear()
      subscriptions.clear()
    },
  }
}
