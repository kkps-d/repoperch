import { randomUUID } from 'node:crypto'
import { lstatSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { ServerResponse } from 'node:http'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { eventId, type Invalidation, type InvalidationArea } from '@forkette/contracts'
import { ReadError, type Repository } from './git.ts'

type Change = (areas?: InvalidationArea[]) => void
type Subscriber = { response: ServerResponse }

const sharedMetadata = /^(?:refs|packed-refs|reftable|config|shallow|info)(?:[\\/]|$)/
const operationMetadata =
  /^(?:MERGE_.+|REBASE_HEAD|rebase-(?:merge|apply)|CHERRY_PICK_HEAD|REVERT_HEAD|sequencer|BISECT_.+)(?:[\\/]|$)/
const workingAreas: InvalidationArea[] = ['paths', 'status']
const refsAreas: InvalidationArea[] = ['refs', 'status']

function watches(change: Change) {
  const watchers = new Map<string, FSWatcher>()
  const failed = new Set<string>()
  function stop(path: string) {
    const watcher = watchers.get(path)
    watchers.delete(path)
    watcher?.close()
  }
  return {
    add(path: string, recursive: boolean, changed: (name: string) => void, optional = false) {
      stop(path)
      failed.delete(path)
      const fail = () => {
        stop(path)
        failed.add(path)
        change()
      }
      try {
        if (!lstatSync(path).isDirectory()) {
          fail()
          return
        }
        const watcher = watch(path, { recursive, persistent: false }, (_, name) =>
          changed(name ?? ''),
        )
        const interrupted = () => {
          if (watchers.get(path) === watcher) fail()
        }
        watcher.on('error', interrupted)
        watcher.on('close', interrupted)
        watchers.set(path, watcher)
      } catch (error) {
        if (!optional || (error as NodeJS.ErrnoException).code !== 'ENOENT') fail()
      }
    },
    healthy: () => failed.size === 0,
    close() {
      for (const path of watchers.keys()) stop(path)
    },
  }
}

function sharedWatches(common: string) {
  const targets = new Set<Change>()
  const notify: Change = (areas) => {
    for (const target of targets) target(areas)
  }
  const shared = watches(notify)
  function addTree(name: string) {
    shared.add(join(common, name), true, () => notify(refsAreas), true)
  }
  shared.add(common, false, (name) => {
    if (name === 'refs' || name === 'reftable' || name === 'info') addTree(name)
    if (!name || sharedMetadata.test(name)) notify(refsAreas)
  })
  for (const name of ['refs', 'reftable', 'info']) addTree(name)
  return { targets, shared }
}

function directoryIdentity(path: string) {
  try {
    const info = lstatSync(path, { bigint: true })
    return `${info.dev}:${info.ino}:${info.isDirectory()}`
  } catch {
    return null
  }
}

function localWatches(repo: Repository, notify: Change) {
  const local = watches(notify)
  const linked = repo.gitDir !== repo.common
  const watchPrivateRefs = () =>
    local.add(join(repo.gitDir, 'refs'), true, () => notify(refsAreas), true)
  if (linked) watchPrivateRefs()
  if (!repo.checkout.bare) {
    const dotGit = join(repo.root, '.git')
    const marker = directoryIdentity(dotGit)
    local.add(repo.root, true, (name) => {
      if (name === '.git') {
        if (linked || directoryIdentity(dotGit) !== marker) notify()
      } else if (!/^\.git[\\/]/.test(name)) notify(workingAreas)
    })
  }
  local.add(repo.gitDir, false, (name) => {
    if (!name) notify()
    else if (name === 'refs' && linked) {
      watchPrivateRefs()
      notify(refsAreas)
    } else if (name === 'index') notify(workingAreas)
    else if (name === 'HEAD' || name === 'config.worktree') notify(['paths', ...refsAreas])
    else if (operationMetadata.test(name)) notify(['status', 'operation'])
  })
  const entries = new Map<string, Map<string, string | null>>()
  for (const path of new Set([repo.root, repo.gitDir, repo.common])) {
    const parent = dirname(path)
    if (parent === path || parent === repo.root || parent === repo.gitDir) continue
    const names = entries.get(parent) ?? new Map<string, string | null>()
    names.set(basename(path), directoryIdentity(path))
    entries.set(parent, names)
  }
  for (const [parent, names] of entries) {
    local.add(parent, false, (name) => {
      if (!name || (names.has(name) && directoryIdentity(join(parent, name)) !== names.get(name)))
        notify()
    })
  }
  return local
}

function send(response: ServerResponse, frame: string) {
  if (!response.destroyed && !response.write(frame)) response.destroy()
}

function frame(event: Invalidation) {
  return `id: ${eventId(event)}\nevent: invalidation\ndata: ${JSON.stringify(event)}\n\n`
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
    for (const { response } of clients) send(response, frame(event))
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

  function mode() {
    return `event: watch\ndata: ${polling ? 'polling' : 'live'}\n\n`
  }

  function updatePolling(next: boolean) {
    if (polling === next) return
    polling = next
    for (const { response } of clients) send(response, mode())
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
    for (const { response } of clients) send(response, ': heartbeat\n\n')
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
    for (const { response } of clients) response.destroy()
    clients.clear()
    remove()
  }

  function subscribe(response: ServerResponse, lastId: string | undefined) {
    const client = { response }
    clients.add(client)
    response.once('close', () => {
      if (clients.delete(client) && !clients.size) close()
    })
    send(response, mode())
    const checkpoint = eventId({ epoch, sequence: 0 })
    const lastIndex = retained.findIndex((event) => eventId(event) === lastId)
    if (lastIndex >= 0) {
      for (const event of retained.slice(lastIndex + 1)) send(response, frame(event))
    } else if (lastId === checkpoint && sequence === retained.length) {
      for (const event of retained) send(response, frame(event))
    } else {
      send(
        response,
        frame({
          target: repo.checkout.target,
          epoch,
          sequence,
          areas: ['resync'],
        }),
      )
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
      request: FastifyRequest,
      reply: FastifyReply,
      authorize: () => Promise<unknown>,
    ) {
      if (reply.raw.destroyed) return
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
      const lastId = request.headers['last-event-id']
      reply.hijack()
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
        'X-Accel-Buffering': 'no',
      })
      monitor.subscribe(reply.raw, typeof lastId === 'string' ? lastId : undefined)
    },
    close() {
      for (const monitor of monitors.values()) monitor.close()
    },
  }
}
