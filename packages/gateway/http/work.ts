import type { FastifyReply } from 'fastify'
import { z } from 'zod'
import { issueSchema, type Target } from '@repoperch/contracts'
import {
  agentError,
  GatewayError,
  missing,
  offline,
  sameTarget,
  unauthorized,
} from '../problems.ts'
import type { Store } from '../storage/store.ts'
import type { AgentInputs } from '../agents/channel.ts'
import type { createAgentListener } from '../agents/listener.ts'

const agentIssue = z.object({ error: issueSchema })
const publicFailures = new Set([400, 403, 404, 409, 410, 422, 429, 500, 503, 504])
type ActiveWork = { sessionId: string; controller: AbortController; target?: Target }

export function createWork(
  store: Store,
  agents: ReturnType<typeof createAgentListener>,
  device: (id: string) => void,
  registered: (target: Target) => Target,
) {
  const active = new Set<ActiveWork>()
  function track(reply: FastifyReply, sessionId: string, target?: Target) {
    const controller = new AbortController()
    const work = { sessionId, controller, target }
    const cancel = () => controller.abort(offline())
    reply.raw.once('close', cancel)
    active.add(work)
    if (reply.raw.destroyed) cancel()
    return {
      signal: controller.signal,
      release() {
        active.delete(work)
        reply.raw.off('close', cancel)
      },
    }
  }

  function cancelSession(sessionId: string) {
    for (const work of active) {
      if (work.sessionId === sessionId) work.controller.abort(unauthorized())
    }
  }
  const sweep = setInterval(() => {
    for (const id of new Set([...active].map((work) => work.sessionId))) {
      if (!store.session(id)) cancelSession(id)
    }
  }, 1000)
  sweep.unref()

  async function requestAgent<T extends keyof AgentInputs>(
    reply: FastifyReply,
    sessionId: string,
    host: string,
    operation: T,
    input: AgentInputs[T],
    target?: Target,
  ) {
    const work = track(reply, sessionId, target)
    try {
      const response = await agents.request(host, operation, input, sessionId, work.signal)
      work.signal.throwIfAborted()
      if (!store.session(sessionId)) throw unauthorized()
      device(host)
      if (target) registered(target)
      if (response.status === 200) return response.body
      const issue = agentIssue.safeParse(response.body)
      if (!publicFailures.has(response.status) || !issue.success) throw agentError()
      const { code, message, retryable } = issue.data.error
      throw new GatewayError(response.status, code, message, retryable)
    } finally {
      work.release()
    }
  }

  return {
    track,
    requestAgent,
    cancelSession,
    forget(target: Target) {
      for (const work of active) {
        if (work.target && sameTarget(work.target, target)) work.controller.abort(missing())
      }
      agents.forget(target)
    },
    close() {
      clearInterval(sweep)
      for (const work of active) work.controller.abort(offline())
    },
  }
}
