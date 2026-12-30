import { afterEach, expect, test } from 'vitest'
import {
  checkoutSchema,
  envelopeSchema,
  hostSchema,
  pageSchema,
  statisticsSchema,
} from '@repoperch/contracts'
import { createServer } from '@repoperch/server'
import { z } from 'zod'
import { repository } from '../fixtures/repository'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})

async function serve(path: string) {
  const app = await createServer({ repositories: [path] })
  cleanup.push(() => app.close())
  const hosts = '/api/v1/hosts'
  const inventory = hosts + '/local/repositories'
  const headers = { host: '127.0.0.1:4317', 'x-repoperch': '1' }
  const read = (url: string, query?: Record<string, string>) => app.inject({ url, query, headers })
  const { data } = envelopeSchema(z.array(hostSchema)).parse((await read(hosts)).json())
  expect(data[0].capabilities).toContain('statistics')
  const { target } = envelopeSchema(pageSchema(checkoutSchema)).parse(
    (await read(inventory)).json(),
  ).data.items[0]
  const endpoint = `${inventory}/${target.repo}/worktrees/${target.worktree}/statistics`
  return {
    target,
    async stats(query?: Record<string, string>) {
      const response = await read(endpoint, query)
      expect(response.statusCode, response.body).toBe(200)
      const result = envelopeSchema(statisticsSchema).parse(response.json())
      expect(result.target).toEqual(target)
      expect(result.generation).toMatch(/^[a-f0-9]{64}$/)
      return result.data
    },
    request: (query: Record<string, string>) => read(endpoint, query),
  }
}

test(
  'counts reachable authors and merges once, using inclusive UTC author dates',
  { timeout: 40000 },
  async () => {
    const repo = repository()
    cleanup.push(repo.dispose)
    const { git } = repo
    const alice = 'Alice <alice@example.invalid>'
    const zee = 'Zee <zee@example.invalid>'
    const commit = (author: string, date: string, text: string) =>
      git('commit', '--allow-empty', '--author', author, '--date', date, '-m', text)

    commit(alice, '2025-01-31T23:30:00-02:00', 'Saturday in UTC, February')
    git('checkout', '-b', 'side')
    commit(zee, '2025-02-02T05:00:00+00:00', 'Sunday')
    git('update-ref', 'refs/remotes/origin/side', 'HEAD')
    git('checkout', 'main')
    commit(alice, '2025-01-30T00:00:00+00:00', 'Thursday, earlier author date than parent')
    git('merge', '--no-ff', '--no-commit', 'side')
    commit(alice, '2025-02-02T23:59:59+00:00', 'Sunday merge')
    git('checkout', '-b', 'tagged')
    commit(zee, '2025-03-03T09:00:00+00:00', 'Monday, reachable only from tag')
    git('tag', '-a', 'release', '-m', 'release')
    git('checkout', 'main')
    git('branch', '-D', 'tagged')
    repo.write('scratch', 'untracked')
    git('stash', 'push', '--include-untracked')

    const api = await serve(repo.path)
    const stats = await api.stats()
    expect(stats).toMatchObject({
      total: 5,
      bounds: { start: '2025-01-30', end: '2025-03-03' },
      shallow: false,
      contributors: [
        { name: 'Alice', email: 'alice@example.invalid', count: 3 },
        { name: 'Zee', email: 'zee@example.invalid', count: 2 },
      ],
      months: [
        { month: '2025-01', total: 1, topCounts: [1, 0] },
        { month: '2025-02', total: 3, topCounts: [2, 1] },
        { month: '2025-03', total: 1, topCounts: [0, 1] },
      ],
      weekdays: [2, 1, 0, 0, 1, 0, 1],
    })
    expect(stats.hours.flatMap((count, hour) => (count ? [hour] : []))).toEqual([0, 1, 5, 9, 23])
    expect(await api.stats({ start: '2025-02-02', end: '2025-02-02' })).toMatchObject({
      total: 2,
      bounds: stats.bounds,
      months: [{ month: '2025-02', total: 2, topCounts: [1, 1] }],
      weekdays: [2, 0, 0, 0, 0, 0, 0],
    })
    expect(await api.stats({ end: '2025-01-31' })).toMatchObject({ total: 1 })
    expect(await api.stats({ start: '2025-03-04' })).toMatchObject({
      total: 0,
      bounds: stats.bounds,
      contributors: [],
      months: [],
    })

    repo.write('.git/shallow', git('rev-parse', 'HEAD') + '\n')
    expect(await api.stats({ start: '2025-02-02', end: '2025-02-02' })).toMatchObject({
      shallow: true,
      total: 2,
    })
  },
)

test('reports empty history and rejects invalid date parameters', { timeout: 30000 }, async () => {
  const repo = repository()
  cleanup.push(repo.dispose)
  const api = await serve(repo.path)
  expect(await api.stats()).toEqual({
    total: 0,
    bounds: null,
    shallow: false,
    contributors: [],
    months: [],
    weekdays: Array(7).fill(0),
    hours: Array(24).fill(0),
  })
  const invalidQueries: Record<string, string>[] = [
    { start: '2025-02-29' },
    { end: '2025-10-02T00:00:00Z' },
    { start: '2025-06-01', end: '2025-05-01' },
    { branch: 'main' },
  ]
  for (const query of invalidQueries) {
    const response = await api.request(query)
    expect(response.statusCode).toBe(400)
    expect(response.json().error.code).toBe('INVALID_QUERY')
  }
})
