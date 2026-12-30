import { QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mockProvider } from '../../src/data/mock'
import type { Checkout, Inspection, Working } from '../../src/data/model'
import {
  createClient,
  inspectionQuery,
  searchQuery,
  timelineQuery,
  workingQuery,
} from '../../src/data/queries'

async function inventory() {
  return mockProvider().inventory(new AbortController().signal)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('checkout queries', () => {
  const client = createClient()
  afterEach(() => client.clear())

  test('isolates identical repositories across hosts, worktrees and history generations', async () => {
    const [main, studio, docs] = await inventory()
    const checkouts = [main, studio, docs, { ...main, generation: '2' }].map((target, index) => {
      const files: Working = {
        Unstaged: [{ path: `${index}.txt`, status: '?', after: String(index) }],
      }
      return {
        target: { ...target, working: vi.fn(async () => files) },
        files,
      }
    })
    for (const { target, files } of checkouts) {
      await expect(client.fetchQuery(workingQuery(target))).resolves.toEqual(files)
    }
    for (const { target, files } of checkouts) {
      expect(client.getQueryData(workingQuery(target).queryKey)).toEqual(files)
      await client.fetchQuery(workingQuery(target))
      expect(target.working).toHaveBeenCalledTimes(1)
    }
  })

  test('keys historical inspections by input and working inspections by snapshot version', async () => {
    const [main] = await inventory()
    const inspect = vi.fn(main.inspect)
    const target = { ...main, inspect }
    const working: Inspection = { to: 0, kind: 'working' }
    const historical: Inspection = { to: 0, from: 1, kind: 'changes' }
    const first: Working = {
      Unstaged: [{ path: 'first.txt', status: '?', after: 'first' }],
    }
    const second: Working = {
      Unstaged: [{ path: 'second.txt', status: '?', after: 'second' }],
    }

    const treeDiff = await client.fetchQuery(inspectionQuery(target, historical, first, 1))
    await expect(client.fetchQuery(inspectionQuery(target, historical, second, 2))).resolves.toBe(
      treeDiff,
    )
    expect(inspect).toHaveBeenCalledExactlyOnceWith(historical, undefined, expect.any(AbortSignal))
    const secondParent = await client.fetchQuery(
      inspectionQuery(target, { ...historical, from: 2 }, first, 1),
    )
    expect(secondParent).not.toEqual(treeDiff)

    await expect(
      client.fetchQuery(inspectionQuery(target, working, first, 1)),
    ).resolves.toContainEqual(expect.objectContaining({ path: 'first.txt', status: 'A' }))
    await expect(
      client.fetchQuery(inspectionQuery(target, working, second, 2)),
    ).resolves.toContainEqual(expect.objectContaining({ path: 'second.txt', status: 'A' }))
    expect(inspect).toHaveBeenCalledTimes(4)
  })

  test('caches timelines independently by revision and file', async () => {
    const [main] = await inventory()
    const optionsAtHead = timelineQuery(main, 0, 'src/options.ts')
    const optionsAtRoot = timelineQuery(main, 22, 'src/options.ts')
    const paginationAtHead = timelineQuery(main, 0, 'src/pagination.ts')
    const timelines = await Promise.all([
      client.fetchQuery(optionsAtHead),
      client.fetchQuery(optionsAtRoot),
      client.fetchQuery(paginationAtHead),
    ])
    expect(timelines.map((entries) => entries.map((entry) => entry.index))).toEqual([
      [1, 3],
      [],
      [2],
    ])
  })

  test('disables working or search reads when the checkout and input do not support them', async () => {
    const [main, , , , unborn, , bare] = await inventory()
    expect(workingQuery(bare).enabled).toBe(false)
    expect(workingQuery(unborn).enabled).toBe(true)
    expect(searchQuery(unborn, 'Message', 'merge').enabled).toBe(false)
    expect(searchQuery(main, 'Refs', 'topic').enabled).toBe(false)
    expect(searchQuery(main, 'Message', '').enabled).toBe(false)
    expect(searchQuery(main, 'Message', 'merge').enabled).toBe(true)
  })

  test('aborts an orphaned request and ignores its late response', async () => {
    const [main] = await inventory()
    const pending = deferred<number[]>()
    const search = vi.fn<Checkout['search']>(() => pending.promise)
    const options = searchQuery({ ...main, search }, 'Message', 'slow')
    const observer = new QueryObserver(client, options)
    const unsubscribe = observer.subscribe(() => {})
    try {
      expect(search).toHaveBeenCalledOnce()
      const signal = search.mock.calls[0][2]
      expect(signal.aborted).toBe(false)
      unsubscribe()
      expect(signal.aborted).toBe(true)

      pending.resolve([7])
      await pending.promise
      expect(client.getQueryData(options.queryKey)).toBeUndefined()
      expect(client.getQueryState(options.queryKey)?.fetchStatus).toBe('idle')
    } finally {
      unsubscribe()
    }
  })

  test('keeps the newer search visible when an older request completes last', async () => {
    const [main] = await inventory()
    const pending = deferred<number[]>()
    const target: Checkout = {
      ...main,
      search: async (mode, text) => (mode === 'Message' && text === 'slow' ? pending.promise : [2]),
    }
    const oldOptions = searchQuery(target, 'Message', 'slow')
    const newOptions = searchQuery(target, 'Path', 'slow')
    // A second subscriber still uses the older search, so its response can reach the cache.
    const otherObserver = new QueryObserver(client, oldOptions)
    const leaveOther = otherObserver.subscribe(() => {})
    const observer = new QueryObserver(client, oldOptions)
    const leave = observer.subscribe(() => {})
    try {
      observer.setOptions(newOptions)
      await expect(client.fetchQuery(newOptions)).resolves.toEqual([2])
      expect(observer.getCurrentResult().data).toEqual([2])

      pending.resolve([1])
      await expect(client.fetchQuery(oldOptions)).resolves.toEqual([1])
      expect(otherObserver.getCurrentResult().data).toEqual([1])
      expect(observer.getCurrentResult().data).toEqual([2])
    } finally {
      leave()
      leaveOther()
    }
  })
})
