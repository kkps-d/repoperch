import { describe, expect, test } from 'vitest'
import { mockProvider } from '../src/data/mock/provider'
import { identity, type Working } from '../src/data/model'
import { guide, options, settings, usage } from '../src/data/mock/fixtures'

async function inventory() {
  return mockProvider().inventory(new AbortController().signal)
}

describe('mock provider', () => {
  test('distinguishes hosts and worktrees and describes special checkouts', async () => {
    const provider = mockProvider()
    const checkouts = await inventory()
    expect(provider.defaults).toEqual([0, 1, 3])
    expect(new Set(checkouts.map(identity)).size).toBe(checkouts.length)
    expect(checkouts[0]).toMatchObject({
      host: 'forge',
      repo: 'atlas',
      worktree: 'default',
      dirty: true,
    })
    expect(checkouts[1]).toMatchObject({
      host: 'studio',
      repo: 'atlas',
      worktree: 'default',
      dirty: false,
    })
    expect(checkouts[2]).toMatchObject({
      host: 'forge',
      repo: 'atlas',
      worktree: 'docs',
      operation: expect.stringContaining('1 conflict'),
    })
    expect(checkouts[4]).toMatchObject({
      head: -1,
      refs: [],
      dirty: true,
      bare: false,
    })
    expect(checkouts[4].graph(null).count).toBe(0)
    expect(checkouts[6]).toMatchObject({ dirty: false, bare: true })
  })

  test('indexes visible history by revision handle and supports ref scope', async () => {
    const [main, studio, , archive] = await inventory()
    const topic = main.graph(2)
    expect(topic.indexAt(0)).toBe(2)
    expect(topic.position(2)).toBe(0)
    expect(topic.position(0)).toBe(-1)
    expect(topic.rowAt(0).node.index).toBe(2)
    expect(studio.graph(null).indexAt(0)).toBe(1)
    expect(studio.revision(1).id).not.toBe(main.revision(1).id)

    const archived = archive.graph(null)
    expect(archived.count).toBe(100000)
    expect(archived.indexAt(archived.position(56789))).toBe(56789)
    expect(archived.rowAt(56789).node.index).toBe(56789)
    expect(archived.rowAt(99997).edges).toHaveLength(2)
    expect(archive.revision(99997).parents).toEqual([99999, 99998])
  })

  test('searches across revision fields and respects checkout history', async () => {
    const signal = new AbortController().signal
    const [main, studio, , archive] = await inventory()
    await expect(main.search('Message', "merge branch 'topic'", signal)).resolves.toEqual([0])
    await expect(studio.search('Message', "merge branch 'topic'", signal)).resolves.toEqual([])
    await expect(main.search('Author', 'mira chen', signal)).resolves.toEqual([0, 5, 10, 15, 20])
    await expect(main.search('Path', 'src/pagination.ts', signal)).resolves.toEqual([0, 2])
    await expect(main.search('Changed text', 'const limit = 5', signal)).resolves.toEqual([1])
    await expect(archive.search('Path', 'component-4999.ts', signal)).resolves.toEqual([99999])
  })

  test('inspects a commit tree, either merge parent, and a working snapshot', async () => {
    const signal = new AbortController().signal
    const [main, , docs] = await inventory()
    const firstParent = await main.inspect({ to: 0, from: 1, kind: 'changes' }, undefined, signal)
    const secondParent = await main.inspect({ to: 0, from: 2, kind: 'changes' }, undefined, signal)
    const tree = await main.inspect({ to: 0, kind: 'tree' }, undefined, signal)
    expect(firstParent).toContainEqual(
      expect.objectContaining({ path: 'src/pagination.ts', status: 'A' }),
    )
    expect(firstParent.some((file) => file.path === options)).toBe(false)
    expect(secondParent).toContainEqual({
      path: options,
      status: 'M',
      before: settings(4),
      after: settings(5),
    })
    expect(tree).toContainEqual({
      path: options,
      status: '',
      after: settings(5),
    })
    expect(tree.map((file) => file.path)).toEqual(tree.map((file) => file.path).sort())

    const files = await main.working(signal)
    expect(files.Staged).toContainEqual({
      path: usage,
      status: 'A',
      after: guide,
    })
    const working = await main.inspect({ to: 0, kind: 'working' }, files, signal)
    expect(working).toContainEqual({
      path: options,
      status: 'M',
      before: settings(5),
      after: files.Unstaged[0].after,
    })
    expect((await docs.working(signal)).Conflicts).toContainEqual(
      expect.objectContaining({ path: usage, status: '!' }),
    )

    const deletion: Working = {
      Staged: [{ path: options, status: 'D', before: settings(5) }],
    }
    await expect(main.inspect({ to: 0, kind: 'working' }, deletion, signal)).resolves.toEqual([
      { path: options, status: 'D', before: settings(5), after: undefined },
    ])
  })

  test('reads a generated archive file and its originating revision', async () => {
    const signal = new AbortController().signal
    const archive = (await inventory())[3]
    const path = 'packages/module-99/src/component-4999.ts'
    const after = 'export const component = 4999\n'
    const tree = await archive.inspect({ to: 0, kind: 'tree' }, undefined, signal)
    expect(tree).toHaveLength(5001)
    expect(tree).toContainEqual({ path, after, status: '' })
    await expect(archive.timeline(0, path, signal)).resolves.toEqual([
      { index: 99999, file: { path, after, status: 'A' }, owners: [99999] },
    ])
    await expect(archive.timeline(99998, path, signal)).resolves.toEqual([])
  })

  test('honors cancellation on every asynchronous read', async () => {
    const checkout = (await inventory())[0]
    const canceled = new Error('Canceled inventory or checkout read')
    const signal = AbortSignal.abort(canceled)
    await Promise.all(
      [
        mockProvider().inventory(signal),
        checkout.working(signal),
        checkout.search('Message', 'merge', signal),
        checkout.inspect({ to: 0, kind: 'tree' }, undefined, signal),
        checkout.timeline(0, options, signal),
      ].map((read) => expect(read).rejects.toBe(canceled)),
    )
  })
})
