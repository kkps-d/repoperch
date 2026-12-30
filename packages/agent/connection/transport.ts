import WebSocket from 'ws'
import { agentMessageLimit, type AgentMessage } from '@repoperch/contracts'
import { ReadError } from '@repoperch/discovery'

export const requestTimeout = 15_000
export type Send = (message: AgentMessage) => void

export function issue(id: string, error: unknown): AgentMessage {
  const known = error instanceof ReadError
  return {
    type: 'result',
    id,
    status: known ? error.status : 503,
    body: {
      error: {
        code: known ? error.code : 'HOST_OFFLINE',
        message: known ? error.message : 'The agent could not complete this request.',
        retryable: known ? error.retryable : true,
        requestId: id,
      },
    },
  }
}

export function sender(socket: WebSocket) {
  function send(message: AgentMessage) {
    if (socket.readyState !== WebSocket.OPEN) return
    let payload = JSON.stringify(message)
    if (Buffer.byteLength(payload) > agentMessageLimit) {
      if (message.type !== 'result') {
        socket.terminate()
        return
      }
      payload = JSON.stringify(
        issue(
          message.id,
          new ReadError(422, 'UNSUPPORTED', 'The response exceeds the agent response limit.'),
        ),
      )
    }
    if (socket.bufferedAmount + Buffer.byteLength(payload) > 2 * agentMessageLimit) {
      socket.terminate()
      return
    }
    socket.send(payload, (error) => {
      if (error) socket.terminate()
    })
  }

  return send
}
