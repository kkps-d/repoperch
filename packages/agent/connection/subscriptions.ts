import type { GatewayMessage } from '@repoperch/contracts'
import type { createAgentService } from '../service.ts'
import { requestTimeout, type Send } from './transport.ts'

export function subscribe(
  service: Awaited<ReturnType<typeof createAgentService>>,
  message: Extract<GatewayMessage, { type: 'subscribe' }>,
  controller: AbortController,
  send: Send,
  release: () => boolean,
) {
  const { id } = message
  const finish = () => {
    if (release() && !controller.signal.aborted) send({ type: 'end', id })
  }
  const deadline = setTimeout(() => {
    finish()
    controller.abort()
  }, requestTimeout)
  void service
    .subscribe(
      message.target,
      {
        send(frame) {
          if (!controller.signal.aborted) send({ type: 'event', id, frame })
        },
        end: finish,
      },
      message.lastEventId,
      controller.signal,
    )
    .then((unsubscribe) => {
      if (controller.signal.aborted) {
        unsubscribe()
        finish()
      } else
        controller.signal.addEventListener(
          'abort',
          () => {
            unsubscribe()
            finish()
          },
          { once: true },
        )
    }, finish)
    .finally(() => clearTimeout(deadline))
}
