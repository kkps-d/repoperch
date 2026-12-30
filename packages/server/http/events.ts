import { eventId } from '@repoperch/contracts'
import { type RouteContext } from './context.ts'
import { targetPath } from './paths.ts'
import { empty } from '../service/validation.ts'

export function registerEventsRoutes({
  server,
  registeredRequest,
  repositories,
  events,
}: RouteContext) {
  const { authorized } = repositories
  server.get(targetPath + '/events', async (request, reply) => {
    empty.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    if (reply.raw.destroyed) return
    const lastId = request.headers['last-event-id']
    reply.hijack()
    const response = reply.raw
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    })
    const send = (frame: string) => {
      if (!response.destroyed && !response.write(frame)) response.destroy()
    }
    const stop = events.subscribe(
      repo,
      () => authorized(repo),
      {
        send: (frame) =>
          send(
            frame.event === 'watch'
              ? `event: watch\ndata: ${frame.data.mode}\n\n`
              : `id: ${eventId(frame.data)}\nevent: invalidation\ndata: ${JSON.stringify(frame.data)}\n\n`,
          ),
        end: () => response.destroy(),
        heartbeat: () => send(': heartbeat\n\n'),
      },
      typeof lastId === 'string' ? lastId : undefined,
    )
    response.once('close', stop)
  })
}
