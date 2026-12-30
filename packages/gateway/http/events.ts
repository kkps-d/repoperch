import { eventId } from '@repoperch/contracts'
import { invalid } from '../problems.ts'
import { empty, targetParams, targetPath } from './paths.ts'
import type { RouteContext } from './context.ts'

export function eventRoutes({ web, requireSession, registered, agents, work }: RouteContext) {
  web.get(targetPath + '/events', async (request, reply) => {
    const session = requireSession(request)
    empty.parse(request.query)
    const target = registered(targetParams.parse(request.params))
    const lastId = request.headers['last-event-id']
    if (
      lastId !== undefined &&
      (typeof lastId !== 'string' || !/^[a-f0-9-]{36}:\d{1,16}$/.test(lastId))
    )
      throw invalid()
    const subscription = work.track(reply, session.id, target)
    const response = reply.raw
    const write = (data: string) => {
      if (!response.destroyed && !response.write(data)) response.destroy()
    }
    const end = () => response.destroy()
    let unsubscribe: () => void
    try {
      unsubscribe = agents.subscribe(
        {
          target,
          end,
          frame(frame) {
            if (frame.event === 'watch') write(`event: watch\ndata: ${frame.data.mode}\n\n`)
            else
              write(
                `id: ${eventId(frame.data)}\nevent: invalidation\ndata: ${JSON.stringify(frame.data)}\n\n`,
              )
          },
        },
        typeof lastId === 'string' ? lastId : undefined,
      )
    } catch (error) {
      subscription.release()
      throw error
    }
    subscription.signal.addEventListener('abort', end, { once: true })
    response.once('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
      subscription.release()
    })
    const heartbeat = setInterval(() => write(': heartbeat\n\n'), 15_000)
    heartbeat.unref()
    if (subscription.signal.aborted) return end()
    reply.hijack()
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    })
    write(': connected\n\n')
  })
}
