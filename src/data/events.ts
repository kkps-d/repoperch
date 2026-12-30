import { useEffect, useEffectEvent, useState } from 'react'
import {
  eventId,
  invalidationSchema,
  type Invalidation,
  type InvalidationArea,
} from '@repoperch/contracts'
import { identity, type LiveCheckout } from './model'
import { checkSession } from './api'

type State = 'connecting' | 'live' | 'polling' | 'stale' | 'unavailable'
type Observation = { state: State; lastContact: number | null }
type Mode = 'live' | 'polling'
type StreamFrame = { kind: 'invalidation'; value: Invalidation } | { kind: 'watch'; mode: Mode }

const initial: Observation = { state: 'connecting', lastContact: null }

function parseFrame(block: string, target: string): StreamFrame | undefined {
  let name = ''
  let id = ''
  const data: string[] = []
  for (const line of block.split(/\r?\n/)) {
    const separator = line.indexOf(':')
    if (separator < 1) continue
    const field = line.slice(0, separator)
    const value = line.slice(separator + 1).replace(/^ /, '')
    if (field === 'event') name = value
    else if (field === 'id') id = value
    else if (field === 'data') data.push(value)
  }
  const payload = data.join('\n')
  if (name === 'watch' && (payload === 'live' || payload === 'polling')) {
    return { kind: 'watch', mode: payload }
  }
  if (name === 'invalidation') {
    const value = invalidationSchema.parse(JSON.parse(payload))
    if (eventId(value) !== id || identity(value.target) !== target)
      throw new Error('Unexpected invalidation')
    return { kind: 'invalidation', value }
  }
}

export async function readEventStream(
  body: ReadableStream<Uint8Array>,
  target: string,
  process: (frame: StreamFrame | undefined) => void,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      pending += decoder.decode(value, { stream: true })
      let match: RegExpMatchArray | null
      while ((match = /\r?\n\r?\n/.exec(pending))) {
        const end = match.index ?? 0
        if (end > 65_536) throw new Error('Invalid event size')
        const frame = parseFrame(pending.slice(0, end), target)
        pending = pending.slice(end + match[0].length)
        process(frame)
      }
      if (pending.length > 65_536) throw new Error('Invalid event size')
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function eventPath(target: LiveCheckout) {
  return (
    '/api/v1/hosts/' +
    encodeURIComponent(target.host) +
    '/repositories/' +
    encodeURIComponent(target.repo) +
    '/worktrees/' +
    encodeURIComponent(target.worktree) +
    '/events'
  )
}

export function useCheckoutEvents(
  target: LiveCheckout | undefined,
  onInvalidate: (
    areas: InvalidationArea[],
    target: LiveCheckout,
    signal: AbortSignal,
  ) => Promise<unknown> | unknown,
) {
  const [observation, setObservation] = useState<{
    target: LiveCheckout
    value: Observation
  }>()
  const invalidate = useEffectEvent(onInvalidate)
  useEffect(() => {
    if (!target) return
    const checkout = target
    const lifecycle = new AbortController()
    const signal = lifecycle.signal
    const key = identity(checkout)
    const pending = new Set<InvalidationArea>()
    let observation = initial
    let mode: Mode = 'live'
    let cursor: Invalidation | undefined
    let stream: AbortController | undefined
    let connecting = false
    let requestedAt = Date.now()
    let retry: ReturnType<typeof setTimeout> | undefined
    let retries = 0
    let running = false
    let lastActivity = 0
    let refreshAgain: ReturnType<typeof setTimeout> | undefined

    function publish(state: State, lastContact = observation.lastContact) {
      if (signal.aborted) return
      observation = { state, lastContact }
      setObservation({ target: checkout, value: observation })
    }

    function refresh(areas: InvalidationArea[] = ['resync']) {
      if (signal.aborted || observation.state === 'unavailable') return
      for (const area of areas) pending.add(area)
      if (running || refreshAgain) return
      // Replay and focus events can arrive together. Scan once for the batch.
      refreshAgain = setTimeout(() => void runRefresh(), 0)
    }

    async function runRefresh() {
      refreshAgain = undefined
      if (signal.aborted || observation.state === 'unavailable') return
      running = true
      requestedAt = Date.now()
      const batch = [...pending]
      pending.clear()
      try {
        await invalidate(batch, checkout, signal)
      } catch {
        // Queries retain their own read errors and last successful data.
      } finally {
        running = false
        if (pending.size) refresh([])
      }
    }

    async function connect() {
      if (signal.aborted || connecting || observation.state === 'unavailable') return
      connecting = true
      clearTimeout(retry)
      stream = new AbortController()
      lastActivity = Date.now()
      const reconnecting = retries > 0
      let unavailable = false
      try {
        const headers: Record<string, string> = {
          'X-RepoPerch': '1',
          Accept: 'text/event-stream',
        }
        if (cursor) headers['Last-Event-ID'] = eventId(cursor)
        const response = await fetch(eventPath(checkout), {
          headers,
          cache: 'no-store',
          signal: stream.signal,
        })
        checkSession(response)
        if ([401, 403, 404].includes(response.status)) {
          unavailable = true
          publish('unavailable')
          await response.body?.cancel()
          return
        }
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get('Content-Type')?.startsWith('text/event-stream')
        ) {
          await response.body?.cancel()
          throw new Error('Unavailable event stream')
        }
        let resyncOnOpen = reconnecting
        await readEventStream(response.body, key, (frame) => {
          if (signal.aborted) return
          lastActivity = Date.now()
          retries = 0
          if (frame?.kind === 'watch') mode = frame.mode
          publish(mode, lastActivity)
          if (resyncOnOpen) {
            resyncOnOpen = false
            refresh()
          }
          if (frame?.kind !== 'invalidation') return
          const event = frame.value
          const continuous =
            cursor && event.epoch === cursor.epoch && event.sequence === cursor.sequence + 1
          cursor = event
          refresh(continuous ? event.areas : ['resync'])
        })
      } catch {
        // Network faults and invalid event streams both require a fresh read.
      } finally {
        connecting = false
        if (!signal.aborted && !unavailable) {
          publish('stale')
          const delay = Math.min(30_000, 1000 * 2 ** retries++)
          retry = setTimeout(
            () => void connect(),
            Math.min(30_000, delay * (1 + Math.random() * 0.25)),
          )
        }
      }
    }

    const focus = () => {
      if (document.hidden || observation.state === 'unavailable') return
      if (observation.state === 'stale') void connect()
      if (Date.now() - requestedAt > 150) refresh()
    }
    const interval = setInterval(() => {
      if (connecting && Date.now() - lastActivity > 45_000) stream?.abort()
      const delay = document.hidden ? 60_000 : observation.state === 'polling' ? 3000 : 15_000
      if (Date.now() - requestedAt >= delay) refresh()
    }, 1000)
    document.addEventListener('visibilitychange', focus)
    window.addEventListener('focus', focus)
    window.addEventListener('online', focus)
    publish('connecting')
    void connect()
    return () => {
      lifecycle.abort()
      stream?.abort()
      clearTimeout(retry)
      clearTimeout(refreshAgain)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', focus)
      window.removeEventListener('focus', focus)
      window.removeEventListener('online', focus)
    }
  }, [target])
  return observation?.target === target ? (observation?.value ?? initial) : initial
}
