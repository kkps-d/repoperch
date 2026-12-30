import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import {
  agentMessageLimit,
  optionalAgentReads,
  type AgentFrame,
  type AgentRequest,
  type AgentMessage,
  type GatewayMessage,
  type Target,
} from '@repoperch/contracts'
import { busy, offline, sameTarget, timeout } from '../problems.ts'
type Result = Extract<AgentMessage, { type: 'result' }>
export type AgentInputs = { [Command in AgentRequest as Command['operation']]: Command['input'] }
type Pending = { resolve: (message: Result) => void; reject: (error: Error) => void }
export type Subscription = { target: Target; frame: (data: AgentFrame) => void; end: () => void }
const maxChannels = 128
const readTimeoutMs = 25_000

function waitForReply(signal: AbortSignal, callback: (pending: Pending) => () => void) {
  return new Promise<Result>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    let remove: (() => void) | undefined
    const release = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      remove?.()
    }
    const fail = (error: Error) => {
      release()
      reject(error)
    }
    const cancel = () => fail(signal.reason)
    const timer = setTimeout(() => fail(timeout()), readTimeoutMs)
    signal.addEventListener('abort', cancel, { once: true })
    try {
      remove = callback({
        resolve: (message) => {
          release()
          resolve(message)
        },
        reject: fail,
      })
    } catch (error) {
      release()
      reject(error)
    }
  })
}

export function channel(
  socket: WebSocket,
  clones: boolean,
  reads: (typeof optionalAgentReads)[number][],
) {
  const pending = new Map<string, Pending>()
  const subscriptions = new Map<string, Subscription>()
  return {
    socket,
    clones,
    reads,
    send(data: GatewayMessage | Result) {
      if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > agentMessageLimit) {
        socket.terminate()
        throw offline()
      }
      socket.send(JSON.stringify(data))
    },
    cancel(id: string) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount <= agentMessageLimit)
        socket.send(JSON.stringify({ type: 'cancel', id }))
    },
    request<T extends keyof AgentInputs>(
      operation: T,
      input: AgentInputs[T],
      scope: string,
      signal: AbortSignal,
    ) {
      if (pending.size >= maxChannels) throw busy()
      const id = randomUUID()
      return waitForReply(signal, (listener) => {
        this.send({ type: 'request', id, operation, scope, input } as AgentRequest)
        pending.set(id, listener)
        return () => {
          if (pending.delete(id)) this.cancel(id)
        }
      })
    },
    subscribe(subscription: Subscription, lastEventId?: string) {
      if (subscriptions.size >= maxChannels) throw busy()
      const id = randomUUID()
      this.send({ type: 'subscribe', id, target: subscription.target, lastEventId })
      subscriptions.set(id, subscription)
      return () => {
        if (subscriptions.delete(id)) this.cancel(id)
      }
    },
    receive(message: Exclude<AgentMessage, { type: 'hello' | 'renew' }>) {
      if (message.type === 'result') {
        const listener = pending.get(message.id)
        pending.delete(message.id)
        listener?.resolve(message)
        return
      }
      const subscription = subscriptions.get(message.id)
      if (!subscription) return
      if (message.type === 'end') {
        subscriptions.delete(message.id)
        subscription.end()
        return
      }
      if (
        message.frame.event === 'invalidation' &&
        !sameTarget(subscription.target, message.frame.data.target)
      ) {
        socket.close(1008, 'Incorrect target')
        return
      }
      subscription.frame(message.frame)
    },
    forget(target: Target) {
      for (const [id, subscription] of subscriptions) {
        if (!sameTarget(target, subscription.target)) continue
        subscriptions.delete(id)
        this.cancel(id)
        subscription.end()
      }
    },
    close(error = offline()) {
      socket.terminate()
      for (const listener of pending.values()) listener.reject(error)
      for (const listener of subscriptions.values()) listener.end()
      subscriptions.clear()
    },
  }
}
