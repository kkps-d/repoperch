import { randomUUID } from 'node:crypto'
import { eventId, type Invalidation, type InvalidationArea } from '@repoperch/contracts'
import { ReadError, type Repository } from '@repoperch/discovery'
import { localWatches, sharedWatches } from './watchers.ts'
export type WatchFrame =
  | { event: 'watch'; data: { mode: 'live' | 'polling' } }
  | { event: 'invalidation'; data: Invalidation }
type Subscriber = {
  send: (frame: WatchFrame) => void
  end: () => void
  heartbeat?: () => void
}

function targetEvents(
  repo: Repository,
  authorize: () => Promise<unknown>,
  group: ReturnType<typeof sharedWatches>,
  remove: () => void,
) {
  const clients = new Set<Subscriber>()
  const retained: Invalidation[] = []
  const pending = new Set<InvalidationArea>()
  const epoch = randomUUID()
  let sequence = 0
  let deadline = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let polling = false
  let checking = false
  let closed = false

  function flush() {
    timer = undefined
    const nextPolling = !local.healthy() || !group.shared.healthy()
    updatePolling(nextPolling)
    const event = {
      target: repo.checkout.target,
      epoch,
      sequence: ++sequence,
      areas: [...pending],
    }
    pending.clear()
    retained.push(event)
    if (retained.length > 256) retained.shift()
    for (const client of clients) client.send({ event: 'invalidation', data: event })
    if (event.areas.includes('resync')) void verify()
  }

  function schedule(areas: InvalidationArea[] = ['resync']) {
    if (closed) return
    for (const area of areas) pending.add(area)
    const now = Date.now()
    if (!timer) deadline = now + 1000
    clearTimeout(timer)
    timer = setTimeout(flush, Math.max(0, Math.min(150, deadline - now)))
    timer.unref()
  }

  function mode(): WatchFrame {
    return { event: 'watch', data: { mode: polling ? 'polling' : 'live' } }
  }

  function updatePolling(next: boolean) {
    if (polling === next) return
    polling = next
    for (const client of clients) client.send(mode())
  }

  const local = localWatches(repo, schedule)
  group.targets.add(schedule)
  polling = !local.healthy() || !group.shared.healthy()
  async function verify() {
    if (checking || closed) return
    checking = true
    try {
      await authorize()
    } catch (error) {
      if (!(error instanceof ReadError && error.retryable)) close()
    } finally {
      checking = false
    }
  }
  const heartbeat = setInterval(() => {
    for (const client of clients) client.heartbeat?.()
    void verify()
  }, 15_000)
  heartbeat.unref()

  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    clearInterval(heartbeat)
    local.close()
    group.targets.delete(schedule)
    for (const client of clients) client.end()
    clients.clear()
    remove()
  }

  function subscribe(client: Subscriber, lastId?: string) {
    clients.add(client)
    client.send(mode())
    const checkpoint = eventId({ epoch, sequence: 0 })
    const lastIndex = retained.findIndex((event) => eventId(event) === lastId)
    if (lastIndex >= 0) {
      for (const event of retained.slice(lastIndex + 1))
        client.send({ event: 'invalidation', data: event })
    } else if (lastId === checkpoint && sequence === retained.length) {
      for (const event of retained) client.send({ event: 'invalidation', data: event })
    } else {
      client.send({
        event: 'invalidation',
        data: {
          target: repo.checkout.target,
          epoch,
          sequence,
          areas: ['resync'],
        },
      })
    }
    return () => {
      if (clients.delete(client) && !clients.size) close()
    }
  }

  return { subscribe, close }
}

export function createRepositoryEvents() {
  const monitors = new Map<string, ReturnType<typeof targetEvents>>()
  const shared = new Map<string, ReturnType<typeof sharedWatches>>()
  return {
    subscribe(
      repo: Repository,
      authorize: () => Promise<unknown>,
      client: Subscriber,
      lastId?: string,
    ) {
      const key = repo.checkout.target.worktree
      let monitor = monitors.get(key)
      if (!monitor) {
        const group = shared.get(repo.common) ?? sharedWatches(repo.common)
        shared.set(repo.common, group)
        monitor = targetEvents(repo, authorize, group, () => {
          monitors.delete(key)
          if (!group.targets.size) {
            group.shared.close()
            shared.delete(repo.common)
          }
        })
        monitors.set(key, monitor)
      }
      return monitor.subscribe(client, lastId)
    },
    forget(worktree: string) {
      monitors.get(worktree)?.close()
    },
    close() {
      for (const monitor of monitors.values()) monitor.close()
    },
  }
}
