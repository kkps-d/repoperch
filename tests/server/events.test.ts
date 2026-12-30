import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { describe, expect, test, vi } from 'vitest'
import { eventId, type Invalidation, type Target } from '@repoperch/contracts'
import { createServer } from '@repoperch/server'
import { readEventStream } from '../../src/data/events'
import { identity } from '../../src/data/model'
import { partiallyStaged } from '../fixtures/repository'

const headers = { 'X-RepoPerch': '1' }
const targetPath = (target: Target) =>
  `/api/v1/hosts/${target.host}/repositories/${target.repo}/worktrees/${target.worktree}`

async function stream(url: string, target: Target, signal: AbortSignal, lastId?: string) {
  const response = await fetch(url + targetPath(target) + '/events', {
    signal,
    headers: lastId ? { ...headers, 'Last-Event-ID': lastId } : headers,
  })
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  const events: Invalidation[] = []
  const done = readEventStream(response.body!, identity(target), (frame) => {
    if (frame?.kind === 'invalidation') events.push(frame.value)
  }).catch((error) => {
    if (!signal.aborted) throw error
  })
  return { events, done }
}

describe('repository event stream', () => {
  test('scopes working files and indexes, shares refs, and resumes a retained ID', async () => {
    const fixture = partiallyStaged()
    const linked = join(fixture.root, 'linked')
    fixture.git('worktree', 'add', '-b', 'linked', linked)
    const app = await createServer({ repositories: [fixture.path, linked] })
    const abort = new AbortController()
    try {
      const url = await app.listen({ host: '127.0.0.1', port: 0 })
      const inventory = await fetch(url + '/api/v1/hosts/local/repositories', {
        headers,
      })
      const { data } = await inventory.json()
      const [main, other]: Target[] = data.items.map((item: { target: Target }) => item.target)
      expect(main.repo).toBe(other.repo)
      expect(main.worktree).not.toBe(other.worktree)
      const denied = await app.inject({
        url: targetPath(main) + '/events',
        headers: { host: 'localhost' },
      })
      expect(denied.statusCode).toBe(403)
      const crossSite = await app.inject({
        url: targetPath(main) + '/events',
        headers: {
          ...headers,
          host: 'localhost',
          origin: 'https://other.invalid',
        },
      })
      expect(crossSite.statusCode).toBe(403)

      const first = await stream(url, main, abort.signal)
      const second = await stream(url, other, abort.signal)
      await vi.waitFor(() => {
        expect(first.events.map((event) => event.areas)).toEqual([['resync']])
        expect(second.events.map((event) => event.areas)).toEqual([['resync']])
      })

      const file = 'file with spaces.txt'
      fixture.write(file, 'working versio1\n')
      fixture.write(file, 'working versio2\n')
      await vi.waitFor(() => expect(first.events[1]?.areas).toContain('paths'))
      await delay(250)
      expect(first.events.slice(1)).toHaveLength(1)
      expect(second.events).toHaveLength(1)

      // The isolated index changes even though the contents of the file do not.
      fixture.git('add', '--', file)
      await vi.waitFor(() => expect(first.events[2]?.areas).toContain('paths'))
      expect(first.events[2]?.areas).not.toContain('refs')
      expect(second.events).toHaveLength(1)

      const replay = await stream(url, main, abort.signal, eventId(first.events[0]))
      await vi.waitFor(() => expect(replay.events).toEqual(first.events.slice(1, 3)))

      fixture.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
      await vi.waitFor(() => {
        expect(first.events.at(-1)?.areas).toContain('refs')
        expect(second.events[1]?.areas).toContain('refs')
      })
      expect(second.events[1]?.areas).not.toContain('paths')

      writeFileSync(join(linked, 'linked.txt'), 'linked only\n')
      await vi.waitFor(() => expect(second.events.at(-1)?.areas).toContain('paths'))
      expect(first.events.at(-1)?.areas).not.toContain('paths')

      // Closing the server also tears down active streams and their watchers.
      const disconnected = Promise.allSettled([first.done, second.done, replay.done])
      await app.close()
      expect(await disconnected).toHaveLength(3)
    } finally {
      abort.abort()
      await app.close()
      fixture.dispose()
    }
  }, 15_000)

  test('decodes frames split across reads and rejects another checkout', async () => {
    const target = { host: 'local', repo: 'repository', worktree: 'worktree' }
    const event: Invalidation = {
      target,
      epoch: '7555e32c-c8c7-4331-b531-4f8b86549f31',
      sequence: 0,
      areas: ['resync'],
    }
    const encoded = new TextEncoder().encode(
      ': heartbeat\r\n\r\nid: ' +
        eventId(event) +
        '\r\nevent: invalidation\r\ndata: ' +
        JSON.stringify(event) +
        '\r\n\r\n',
    )
    const body = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const byte of encoded) controller.enqueue(Uint8Array.of(byte))
          controller.close()
        },
      })
    const records = vi.fn()
    await readEventStream(body(), identity(target), records)
    expect(records.mock.calls).toEqual([[undefined], [{ kind: 'invalidation', value: event }]])
    await expect(
      readEventStream(body(), identity({ ...target, worktree: 'another' }), vi.fn()),
    ).rejects.toThrow('Unexpected invalidation')
  })
})
