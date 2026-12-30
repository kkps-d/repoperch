import { afterEach, expect, test } from 'vitest'
import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  cloneSchema,
  compareClones,
  envelopeSchema,
  cloneGraphLimit,
  type CloneObservation,
} from '@repoperch/contracts'
import { createGitService } from '@repoperch/server'
import { repository, partiallyStaged } from '../fixtures/repository.ts'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})

function fixture(dirty = false) {
  const repo = dirty ? partiallyStaged() : repository()
  cleanup.push(repo.dispose)
  return repo
}

function clone(source: ReturnType<typeof fixture>) {
  const clone = fixture()
  cpSync(join(source.path, '.git', 'objects'), join(clone.path, '.git', 'objects'), {
    recursive: true,
  })
  clone.git('update-ref', 'refs/heads/main', source.git('rev-parse', 'HEAD'))
  clone.git('reset', '--hard')
  return clone
}

async function serve(...paths: string[]) {
  const service = await createGitService({ repositories: paths })
  cleanup.push(() => service.server.close())
  const targets = await Promise.all(
    paths.map(async (path) => (await service.inspect(path)).checkout.target),
  )
  return async (index: number, branch?: string) => {
    const response = await service.read(
      {
        target: targets[index],
        resource: 'clones',
        query: branch === undefined ? '' : '?branch=' + encodeURIComponent(branch),
      },
      new AbortController().signal,
    )
    expect(response.status).toBe(200)
    return envelopeSchema(cloneSchema).parse(response.body)
  }
}

test('inventory strips credentials and uses only configured fetch URLs', async () => {
  const repo = fixture()
  repo.git(
    'remote',
    'add',
    'origin',
    'https://user:secret@GitHub.com/Org/App.git?token=private#frag',
  )
  repo.git('config', '--add', 'remote.origin.url', 'git@github.com:Org/App.git')
  repo.git('config', '--add', 'remote.origin.url', 'ssh://git@github.com:2222/Org/App.git')
  repo.git('config', 'remote.origin.pushurl', 'git@github.com:private/push.git')
  repo.git('remote', 'add', 'upstream', 'ssh://git@github.com/Org/Source.git')
  repo.git('remote', 'add', 'mirror', 'git@alias:Org/Source.git')
  repo.git('remote', 'add', 'local', '../another-repo')
  repo.git('remote', 'add', 'rewritten', 'https://example.org/Org/Source.git')
  repo.git('config', 'url.https://example.net/.insteadOf', 'https://example.org/')
  const observe = await serve(repo.path)
  const before = await observe(0)
  expect(before.data).toMatchObject({
    head: { kind: 'unborn', branch: 'main' },
    tip: null,
    graph: [],
    counts: null,
    remotes: [
      { name: 'origin', url: 'github.com/Org/App' },
      { name: 'origin', url: 'ssh://github.com:2222/Org/App.git' },
      { name: 'upstream', url: 'github.com/Org/Source' },
      { name: 'mirror', url: 'scp://alias/Org/Source.git' },
    ],
  })
  repo.git('remote', 'rename', 'origin', 'fork')
  expect((await observe(0)).generation).not.toBe(before.generation)
})

test(
  'compares local branches independently of checkout edits and follows a force-push',
  { timeout: 20000 },
  async () => {
    const a = fixture(true)
    const b = clone(a)
    const root = a.git('rev-parse', 'HEAD')
    b.git('checkout', '-b', 'release/v1')
    const observe = await serve(a.path, b.path)
    const index = join(a.path, '.git', 'index')
    const before = readFileSync(index)
    const first = await observe(0, '')
    const second = await observe(1, 'release/v1')
    expect(first.data.counts).toEqual({
      distinct: 2,
      staged: 1,
      unstaged: 1,
      untracked: 1,
      conflicts: 0,
    })
    expect(second.data.counts?.distinct).toBe(0)
    expect(compareClones(first.data, second.data).relation).toBe('same')
    expect(readFileSync(index)).toEqual(before)
    expect((await observe(1, root)).data.tip).toBeNull()
    expect((await observe(1, 'main~1')).data.tip).toBeNull()
    b.git('commit', '--allow-empty', '-m', 'server')
    const advanced = await observe(1, 'release/v1')
    expect(compareClones(first.data, advanced.data)).toMatchObject({
      relation: 'behind',
      leftCount: 0,
      rightCount: 1,
      right: [{ subject: 'server' }],
      common: root,
    })
    a.git('commit', '-m', 'desktop')
    const left = await observe(0, 'main')
    expect(compareClones(left.data, advanced.data)).toMatchObject({
      relation: 'diverged',
      leftCount: 1,
      rightCount: 1,
      left: [{ subject: 'desktop' }],
      common: root,
    })
    b.git('checkout', '--detach')
    b.git('branch', '-f', 'release/v1', root)
    const reset = await observe(1, 'release/v1')
    expect(reset.generation).not.toBe(advanced.generation)
    expect(reset.data.head.kind).toBe('detached')
    expect(compareClones(left.data, reset.data).relation).toBe('ahead')
    expect((await observe(1, '')).data.tip).toBe(advanced.data.tip)
  },
)

test('a shallow boundary cannot establish unrelated histories or exact counts', async () => {
  const full = fixture()
  for (const subject of ['base', 'second', 'third'])
    full.git('commit', '--allow-empty', '-m', subject)
  const shallow = clone(full)
  shallow.write('.git/shallow', full.git('rev-parse', 'HEAD^') + '\n')
  const observe = await serve(full.path, shallow.path)
  const a = (await observe(0, 'main')).data
  const b = (await observe(1, 'main')).data
  expect(b.limitation).toBe('shallow')
  expect(compareClones(a, b).relation).toBe('same')
  const base = { ...a, tip: a.graph[2].oid, graph: a.graph.slice(2) }
  expect(compareClones(base, b).relation).toBe('unknown')
  expect(compareClones(base, a).relation).toBe('behind')
  expect(compareClones({ ...base, objectFormat: 'sha256' }, b).relation).toBe('incompatible')
  const other = {
    ...base,
    tip: 'a'.repeat(40),
    graph: [{ ...base.graph[0], oid: 'a'.repeat(40) }],
  }
  expect(compareClones(other, a).relation).toBe('unrelated')
  expect(compareClones(other, b).relation).toBe('unknown')
  expect(compareClones({ ...a, tip: null }, b).relation).toBe('missing')
  expect(compareClones(a, { ...other, graph: [], limitation: 'timeout' }).relation).toBe('unknown')
  expect(
    cloneSchema.safeParse({
      ...a,
      graph: Array(cloneGraphLimit + 1).fill(a.graph[0]),
    }).success,
  ).toBe(false)
})

test('counts are exact when all traversal boundaries fall behind common commits', () => {
  const oid = (index: number) => index.toString(16).padStart(40, '0')
  const commit = (n: number, parents: number[]) => ({
    oid: oid(n),
    parents: parents.map(oid),
    subject: 'commit',
    authoredAt: '2020-01-01T00:00:00Z',
  })
  const common = Array.from({ length: cloneGraphLimit - 1 }, (_, i) => commit(i + 3, [i + 4]))
  const a: CloneObservation = {
    head: { kind: 'detached', oid: oid(1) },
    branches: [],
    remotes: [],
    counts: null,
    objectFormat: 'sha1',
    tip: oid(1),
    graph: [commit(1, [3]), ...common],
    limitation: 'limit',
  }
  const b = { ...a, tip: oid(2), graph: [commit(2, [3]), ...common] }
  expect(compareClones(a, b)).toMatchObject({
    relation: 'diverged',
    leftCount: 1,
    rightCount: 1,
    common: oid(3),
  })
  const merge = { ...a, graph: [commit(1, [3, 9999]), ...common] }
  expect(compareClones(merge, b)).toMatchObject({
    relation: 'unknown',
    leftCount: null,
    rightCount: null,
  })
  const ahead = { ...a, graph: [commit(1, [2]), ...common] }
  expect(compareClones(ahead, b)).toMatchObject({
    relation: 'ahead',
    leftCount: 1,
    rightCount: 0,
  })
})
