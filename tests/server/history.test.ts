import { afterEach, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import {
  changeSchema,
  checkoutSchema,
  commitDetailSchema,
  comparePageSchema,
  compareWorkingPageSchema,
  diffSchema,
  envelopeSchema,
  historyPageSchema,
  navigatorSchema,
  pageSchema,
  searchPageSchema,
  type GraphRow,
} from '@repoperch/contracts'
import { createServer } from '@repoperch/server'
import { repository } from '../fixtures/repository'

const inventory = '/api/v1/hosts/local/repositories'
const headers = { host: '127.0.0.1:4317', 'x-repoperch': '1' }
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})

function fixture() {
  const repo = repository()
  cleanup.push(repo.dispose)
  function commit(name: string, files: Record<string, string>, date = '2020-01-01 20:00:00 +0530') {
    for (const [path, content] of Object.entries(files)) repo.write(path, content)
    repo.git('add', '--all')
    repo.git('commit', '-m', name, '-m', 'Body for ' + name, '--date=' + date)
    return repo.git('rev-parse', 'HEAD')
  }
  return { ...repo, commit }
}

async function serve(...repositories: string[]) {
  const app = await createServer({ repositories })
  cleanup.push(() => app.close())
  const request = (url: string) => app.inject({ headers, url })
  async function get(url: string) {
    const response = await request(url)
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200)
    return response.json()
  }
  const checkouts = envelopeSchema(pageSchema(checkoutSchema)).parse(await get(inventory)).data
    .items
  const bases = checkouts.map(
    ({ target }) => inventory + '/' + target.repo + '/worktrees/' + target.worktree,
  )
  const [base] = bases
  const history = async (query?: Record<string, string>) =>
    envelopeSchema(historyPageSchema).parse(
      await get(base + '/history?' + new URLSearchParams(query)),
    )
  const detail = async (oid: string, generation: string) =>
    envelopeSchema(commitDetailSchema).parse(
      await get(base + '/commits/' + oid + '?' + new URLSearchParams({ generation })),
    )
  const changes = async (oid: string, query?: Record<string, string>) =>
    envelopeSchema(pageSchema(changeSchema)).parse(
      await get(base + '/commits/' + oid + '/changes?' + new URLSearchParams(query)),
    )
  const diff = async (comparisonId: string) =>
    envelopeSchema(diffSchema).parse(await get(base + '/diff?comparisonId=' + comparisonId))
  const compareUrl = (query: Record<string, string>, target = base) =>
    target + '/compare?' + new URLSearchParams({ mode: 'direct', ...query })
  const compare = async (query: Record<string, string>) =>
    envelopeSchema(comparePageSchema).parse(await get(compareUrl(query)))
  const workingUrl = (query: Record<string, string>, target = base) =>
    target + '/compare-working?' + new URLSearchParams(query)
  const compareWorking = async (query: Record<string, string>) =>
    envelopeSchema(compareWorkingPageSchema).parse(await get(workingUrl(query)))
  return {
    base,
    bases,
    request,
    history,
    detail,
    changes,
    diff,
    compareUrl,
    compare,
    workingUrl,
    compareWorking,
  }
}

test('avatar lookups return normalized hashes only for commits in the requested history', async () => {
  const repo = fixture()
  repo.git('commit', '--allow-empty', '-m', 'First', '--author=Sam <Sam@Example.Invalid>')
  const first = repo.git('rev-parse', 'HEAD')
  const second = repo.commit('Second', { 'file.txt': 'content' })
  const api = await serve(repo.path)
  const { generation } = await api.history()
  const url = api.base + '/avatars?generation=' + generation + '&oids='
  const result = await api.request(url + first + ',' + second)
  expect(result.statusCode).toBe(200)
  const digest = (email: string) => createHash('sha256').update(email).digest('hex')
  expect(result.json().data).toEqual({
    [first]: digest('sam@example.invalid'),
    [second]: digest('test@example.invalid'),
  })
  expect(result.body).not.toContain('@')
  expect((await api.request(url + 'a'.repeat(40))).statusCode).toBe(404)
  expect((await api.request(url + Array(41).fill(first).join(','))).statusCode).toBe(400)
})

test(
  'compares a commit to a tracked working snapshot and rejects expired pages and previews',
  { timeout: 60000 },
  async () => {
    const repo = fixture()
    const foreign = fixture()
    const from = repo.commit('before', {
      'partial.txt': 'base value\n',
      'unchanged.txt': 'base value\n',
      'old.txt': 'rename me\n',
      'removed.txt': 'delete me\n',
    })
    repo.git('mv', '--', 'old.txt', 'renamed.txt')
    repo.git('rm', '--', 'removed.txt')
    const tip = repo.commit('after', {
      'partial.txt': 'committed value\n',
      'unchanged.txt': 'committed value\n',
    })
    const foreignOid = foreign.commit('outside', { 'other.txt': 'outside\n' })
    const api = await serve(repo.path, foreign.path)
    const generation = (await api.history()).generation!
    const query = { generation, from }
    const clean = await api.compareWorking(query)
    expect(clean.data.items.map((item) => [item.displayPath, item.kind])).toEqual([
      ['partial.txt', 'modify'],
      ['removed.txt', 'delete'],
      ['renamed.txt', 'rename'],
      ['unchanged.txt', 'modify'],
    ])
    const cleanDiff = await api.diff(clean.data.items[3].comparisonId)
    expect(cleanDiff.generation).toBe(clean.data.snapshot)
    expect(cleanDiff.data).toMatchObject({
      before: 'base value\n',
      after: 'committed value\n',
    })
    expect((await api.compareWorking({ generation, from: tip })).data.items).toEqual([])

    repo.write('partial.txt', 'staged value\n')
    repo.write('staged.txt', 'staged addition\n')
    repo.git('add', '--', 'partial.txt', 'staged.txt')
    repo.write('partial.txt', 'working value\n')
    repo.write('unchanged.txt', 'base value\n')
    repo.write('untracked.txt', 'untracked value\n')
    const index = readFileSync(join(repo.path, '.git', 'index'))
    const objects = repo.git('count-objects', '-v')

    const first = await api.compareWorking({ ...query, limit: '1' })
    expect(first.data.items).toMatchObject([{ displayPath: 'partial.txt', kind: 'modify' }])
    const partialHandle = first.data.items[0].comparisonId
    const patch = await api.diff(partialHandle)
    expect(patch.generation).toBe(first.data.snapshot)
    expect(patch.data).toMatchObject({
      before: 'base value\n',
      after: 'working value\n',
      right: { label: 'Local Changes' },
    })
    const cursor = first.data.nextCursor!
    const second = await api.compareWorking({ ...query, limit: '1', cursor })
    expect(second.data.snapshot).toBe(first.data.snapshot)
    expect(second.data.items).toMatchObject([{ displayPath: 'removed.txt', kind: 'delete' }])
    const complete = await api.compareWorking(query)
    expect(complete.data.items.map((item) => [item.displayPath, item.kind])).toEqual([
      ['partial.txt', 'modify'],
      ['removed.txt', 'delete'],
      ['renamed.txt', 'rename'],
      ['staged.txt', 'add'],
    ])
    expect((await api.request(api.workingUrl({ ...query, from: foreignOid }))).statusCode).toBe(404)
    expect((await api.request(api.workingUrl(query, api.bases[1]))).statusCode).toBe(410)
    expect((await api.request(api.workingUrl({ ...query, from: 'HEAD' }))).statusCode).toBe(400)
    expect(
      (await api.request(api.bases[1] + '/diff?comparisonId=' + partialHandle)).statusCode,
    ).toBe(400)

    repo.write('partial.txt', 'another value\n')
    const stale = await api.request(api.base + '/diff?comparisonId=' + partialHandle)
    expect(stale.statusCode).toBe(409)
    expect(stale.json().error.code).toBe('SNAPSHOT_CHANGED')
    expect((await api.request(api.workingUrl({ ...query, limit: '1', cursor }))).statusCode).toBe(
      410,
    )
    expect(readFileSync(join(repo.path, '.git', 'index'))).toEqual(index)
    expect(repo.git('rev-parse', 'HEAD')).toBe(tip)
    expect(repo.git('count-objects', '-v')).toBe(objects)
  },
)

test('compares conflicted working content and a staged gitlink to a commit', async () => {
  const repo = fixture()
  const from = repo.commit('base', {
    'conflict.txt': 'base\n',
    link: 'file\n',
  })
  repo.git('switch', '-c', 'other')
  repo.commit('other', { 'conflict.txt': 'other\n' })
  repo.git('switch', '-')
  repo.commit('current', { 'conflict.txt': 'current\n' })
  expect(() => repo.git('merge', 'other')).toThrow()
  repo.git('update-index', '--add', '--cacheinfo', '160000,' + from + ',link')
  unlinkSync(join(repo.path, 'link'))

  const api = await serve(repo.path)
  const generation = (await api.history()).generation!
  const { items } = (await api.compareWorking({ generation, from })).data
  expect(items).toMatchObject([
    { displayPath: 'conflict.txt', kind: 'modify' },
    { displayPath: 'link', kind: 'type', newMode: '160000' },
  ])
  expect((await api.diff(items[0].comparisonId)).data.after).toContain('<<<<<<< HEAD')
  expect((await api.diff(items[1].comparisonId)).data.kind).toBe('submodule')
}, 30000)

test(
  'compares pinned endpoint trees, pages changes and reverses the native diff',
  { timeout: 30000 },
  async () => {
    const repo = fixture()
    const foreign = fixture()
    const from = repo.commit('before', {
      'old.txt': 'rename me\n',
      'file.txt': 'original\n',
    })
    repo.git('mv', '--', 'old.txt', 'new.txt')
    const to = repo.commit('after', {
      'file.txt': 'replacement\n',
      'added.txt': 'addition\n',
    })
    const foreignOid = foreign.commit('other repository', {
      'foreign.txt': 'foreign\n',
    })
    const api = await serve(repo.path, foreign.path)
    const generation = (await api.history()).generation!
    const query = { generation, from, to }
    const first = await api.compare({ ...query, limit: '1' })
    expect(first.data).toMatchObject({
      from,
      to,
      status: 'ready',
      base: null,
      bases: [],
    })
    expect(first.data.nextCursor).toBeTruthy()
    expect(first.data.items).toMatchObject([{ displayPath: 'added.txt', kind: 'add' }])
    expect((await api.request(api.compareUrl({ ...query, to: foreignOid }))).statusCode).toBe(404)
    expect((await api.request(api.compareUrl(query, api.bases[1]))).statusCode).toBe(410)
    expect((await api.request(api.compareUrl({ ...query, from: 'HEAD' }))).statusCode).toBe(400)

    repo.commit('advance HEAD', { 'file.txt': 'later\n' })
    const indexPath = join(repo.path, '.git', 'index')
    const index = readFileSync(indexPath)
    const head = repo.git('rev-parse', 'HEAD')
    const nextPage = { ...query, limit: '1', cursor: first.data.nextCursor! }
    expect(
      (await api.request(api.compareUrl({ ...nextPage, from: to, to: from }))).statusCode,
    ).toBe(410)
    const second = await api.compare(nextPage)
    expect(second.data.items).toMatchObject([{ displayPath: 'file.txt', kind: 'modify' }])
    expect((await api.diff(second.data.items[0].comparisonId)).data).toMatchObject({
      before: 'original\n',
      after: 'replacement\n',
    })
    const swapped = await api.compare({ ...query, from: to, to: from })
    expect(swapped.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayPath: 'old.txt',
          previousPath: 'new.txt',
          kind: 'rename',
        }),
        expect.objectContaining({ displayPath: 'added.txt', kind: 'delete' }),
      ]),
    )
    const modified = swapped.data.items.find((item) => item.displayPath === 'file.txt')!
    expect((await api.diff(modified.comparisonId)).data).toMatchObject({
      before: 'replacement\n',
      after: 'original\n',
    })
    expect(
      (await api.request(api.bases[1] + '/diff?comparisonId=' + modified.comparisonId)).statusCode,
    ).toBe(400)
    expect((await api.compare({ ...query, from: to, to: from, auto: '1' })).data).toMatchObject({
      from,
      to,
    })
    expect((await api.compare({ ...query, to: from })).data.items).toEqual([])
    expect(readFileSync(indexPath)).toEqual(index)
    expect(repo.git('rev-parse', 'HEAD')).toBe(head)
    expect(repo.git('status', '--porcelain')).toBe('')
  },
)

test(
  'orders non-ancestral endpoints by committer time and full OID, and reviews the common base',
  { timeout: 30000 },
  async () => {
    const repo = fixture()
    const root = repo.commit('root', { 'file.txt': 'root\n' })
    const tree = repo.git('rev-parse', 'HEAD^{tree}')
    function branch(name: string, seconds: number, parent: string) {
      repo.write(
        'commit-object',
        [
          'tree ' + tree,
          'parent ' + parent,
          'author Fixture <test@example.invalid> 1700000000 +0000',
          'committer Fixture <test@example.invalid> ' + seconds + ' +0000',
          '',
          name,
          '',
        ].join('\n'),
      )
      const oid = repo.git('hash-object', '-t', 'commit', '-w', 'commit-object')
      repo.git('update-ref', 'refs/heads/' + name, oid)
      return oid
    }
    const early = branch('early', 1700000000, root)
    const late = branch('late', 1700000010, root)
    const sameTime = branch('also-early', 1700000000, root)
    const api = await serve(repo.path)
    const generation = (await api.history()).generation!
    const query = { generation, from: late, to: early, auto: '1' }
    expect((await api.compare(query)).data).toMatchObject({
      from: early,
      to: late,
    })
    const [first, second] = [early, sameTime].sort()
    expect((await api.compare({ ...query, from: second, to: first })).data).toMatchObject({
      from: first,
      to: second,
    })
    expect((await api.compare({ ...query, from: early, to: root })).data).toMatchObject({
      from: root,
      to: early,
    })
    expect(
      (
        await api.compare({
          generation,
          from: late,
          to: early,
          mode: 'merge-base',
        })
      ).data,
    ).toMatchObject({
      from: late,
      to: early,
      base: root,
      bases: [root],
      status: 'ready',
      items: [],
    })
  },
)

test(
  'distinguishes ambiguous, unrelated and incomplete ancestry in branch review',
  { timeout: 30000 },
  async () => {
    const repo = fixture()
    const root = repo.commit('root', { 'file.txt': 'root\n' })
    repo.git('branch', 'topic')
    const a = repo.commit('a', { 'file.txt': 'a\n' })
    repo.git('checkout', 'topic')
    const b = repo.commit('b', { 'file.txt': 'b\n' })
    const tree = repo.git('rev-parse', b + '^{tree}')
    const left = repo.git('commit-tree', tree, '-p', a, '-p', b, '-m', 'left merge')
    const right = repo.git('commit-tree', tree, '-p', b, '-p', a, '-m', 'right merge')
    const unrelated = repo.git('commit-tree', tree, '-m', 'unrelated')
    repo.git('update-ref', 'refs/heads/left', left)
    repo.git('update-ref', 'refs/heads/right', right)
    repo.git('update-ref', 'refs/heads/unrelated', unrelated)
    const api = await serve(repo.path)
    const generation = (await api.history()).generation!
    const query = { generation, from: left, to: right, mode: 'merge-base' }
    expect((await api.compare(query)).data).toMatchObject({
      status: 'multiple',
      base: null,
      bases: [a, b].sort(),
      items: [],
    })
    const chosen = (await api.compare({ ...query, base: a })).data
    expect(chosen).toMatchObject({
      status: 'ready',
      base: a,
      items: [{ displayPath: 'file.txt' }],
    })
    expect((await api.diff(chosen.items[0].comparisonId)).data).toMatchObject({
      before: 'a\n',
      after: 'b\n',
    })
    expect((await api.request(api.compareUrl({ ...query, base: root }))).statusCode).toBe(400)
    expect((await api.compare({ ...query, to: unrelated })).data).toMatchObject({
      status: 'none',
      base: null,
      bases: [],
      items: [],
    })
    repo.write('.git/shallow', a + '\n' + b + '\n')
    expect((await api.request(api.compareUrl(query))).statusCode).toBe(410)
    const shallow = {
      ...query,
      generation: (await api.history()).generation!,
      from: a,
      to: b,
    }
    expect((await api.compare(shallow)).data).toMatchObject({
      status: 'shallow',
      base: null,
      bases: [],
      items: [],
    })
    expect((await api.compare({ ...shallow, mode: 'direct' })).data).toMatchObject({
      status: 'ready',
      items: [{ displayPath: 'file.txt' }],
    })
    expect((await api.compare({ ...shallow, from: left, to: a })).data).toMatchObject({
      status: 'ready',
      base: a,
    })
    expect((await api.compare({ ...shallow, from: left, to: right })).data).toMatchObject({
      status: 'multiple',
      bases: [a, b].sort(),
    })
  },
)

test(
  'searches frozen graph roots with query-bound cursors and literal matches',
  { timeout: 15000 },
  async () => {
    const repo = fixture()
    const root = repo.commit('initial', { '-file [x].txt': 'line\n--all .* [x]\n' })
    repo.git('branch', 'topic')
    repo.git('mv', '--', '-file [x].txt', 'new.txt')
    repo.git('commit', '-m', 'rename')
    const rename = repo.git('rev-parse', 'HEAD')
    const main = repo.commit('main', { 'new.txt': 'line\n' })
    repo.git('checkout', 'topic')
    const topic = repo.commit('topic', { 'topic.txt': 'topic\n' })
    repo.git('checkout', 'main')
    const api = await serve(repo.path)
    const { generation, data } = await api.history()
    const url = (query: string, options: Record<string, string> = {}) =>
      api.base +
      '/search?' +
      new URLSearchParams({
        generation: generation!,
        mode: 'message',
        scope: 'repository',
        query,
        ...options,
      })
    async function search(query: string, options?: Record<string, string>) {
      const response = await api.request(url(query, options))
      expect(response.statusCode, response.body).toBe(200)
      return envelopeSchema(searchPageSchema).parse(response.json()).data
    }
    const first = await search('test@example', { mode: 'author', limit: '1' })
    expect(first.items[0].oid).toBe(data.items[0].oid)
    expect(first.nextCursor).toBeTruthy()
    const next = { mode: 'author', limit: '1', cursor: first.nextCursor! }
    expect((await api.request(url('Fixture', next))).statusCode).toBe(410)
    expect((await api.request(url('test@example', { ...next, scope: 'branch' }))).statusCode).toBe(
      410,
    )
    repo.commit('after', { 'after.txt': 'after' })
    expect((await search('test@example', next)).items[0].oid).toBe(data.items[1].oid)
    expect((await search('body for')).items.map((item) => item.oid)).toEqual(
      data.items.filter((item) => item.oid !== rename).map((item) => item.oid),
    )
    expect((await search('topic', { scope: 'branch' })).items).toEqual([])
    expect((await search('topic')).items[0].oid).toBe(topic)
    expect((await search(root.slice(0, 8).toUpperCase())).items[0].oid).toBe(root)
    expect((await search('[x]', { mode: 'path' })).items).toEqual([
      expect.objectContaining({ oid: rename, paths: ['new.txt'] }),
      expect.objectContaining({ oid: root, paths: ['-file [x].txt'] }),
    ])
    expect((await search('--ALL .* [x]', { mode: 'diff' })).items).toEqual([
      expect.objectContaining({ oid: main, paths: ['new.txt'] }),
      expect.objectContaining({ oid: root, paths: ['-file [x].txt'] }),
    ])
    expect((await search('.*', { mode: 'diff' })).items).toHaveLength(2)
    expect((await api.request(url('x', { mode: '--all' }))).statusCode).toBe(400)
    expect((await api.request(url('x', { generation: 'a'.repeat(64) }))).statusCode).toBe(410)
  },
)

test('freezes ref labels and graph lanes across page sizes and a moving branch', { timeout: 15000 }, async () => {
  const repo = fixture()
  const root = repo.commit('root', { 'root.txt': 'root\n' }, '2025-01-01 20:00:00 +0530')
  repo.git('branch', 'topic')
  const main = repo.commit('main work', { 'main.txt': 'main\n' })
  repo.git('checkout', 'topic')
  const topic = repo.commit('topic work', { 'topic.txt': 'topic\n' })
  repo.git('checkout', 'main')
  repo.git('merge', '--no-ff', '-m', 'merge', 'topic')
  const merge = repo.git('rev-parse', 'HEAD')
  repo.git('tag', '-a', 'v1', '-m', 'tag', root)
  repo.git('tag', '-a', 'nested', '-m', 'nested tag', 'v1')
  repo.git('tag', 'blob', root + ':root.txt')
  repo.git('update-ref', 'refs/remotes/origin/main', main)
  repo.git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
  repo.git('branch', '--set-upstream-to=origin/main')
  repo.write('root.txt', 'stash\n')
  repo.git('stash', 'push', '-m', 'excluded')
  const stash = repo.git('rev-parse', 'refs/stash')
  const indexFile = join(repo.path, '.git', 'index')
  const baseline = readFileSync(indexFile)

  const api = await serve(repo.path)
  const full = await api.history({ limit: '100' })
  const { generation } = full
  expect(generation).toBeTruthy()
  expect(full.data.head).toEqual({
    kind: 'branch',
    branch: 'main',
    oid: merge,
  })
  expect(full.data.upstream).toMatchObject({
    ref: 'origin/main',
    ahead: 2,
    behind: 0,
    state: 'available',
  })
  expect(full.data.items.map((row) => row.oid)).toEqual(
    repo.git('rev-list', '--topo-order', merge, topic, main, root).split('\n'),
  )
  expect(full.data.items[0]).toMatchObject({
    oid: merge,
    parents: [main, topic],
    connected: false,
  })
  expect(full.data.items[0].edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ from: 0, to: 0, parent: main }),
      expect.objectContaining({ from: 0, to: 1, parent: topic }),
    ]),
  )
  const matches = await api.request(
    api.base +
      '/search?' +
      new URLSearchParams({
        generation: generation!,
        mode: 'diff',
        scope: 'branch',
        query: 'topic',
      }),
  )
  expect(
    envelopeSchema(searchPageSchema)
      .parse(matches.json())
      .data.items.map((item) => item.oid),
  ).toEqual([merge, topic])
  expect(full.data.items.find((row) => row.oid === root)?.refs).toEqual([
    'refs/tags/nested',
    'refs/tags/v1',
  ])
  expect((await api.request(api.base + '/commits/' + stash)).statusCode).toBe(404)
  expect((await api.request(api.base + '/history?stash=' + main)).statusCode).toBe(404)
  const comparison = await api.history({stash})
  expect(comparison.data.items.find(item => item.oid === stash)?.parents[0]).toBe(merge)
  expect(comparison.generation).not.toBe(generation)
  expect(readFileSync(indexFile)).toEqual(baseline)

  const first = await api.history({ limit: '1' })
  expect(first.generation).toBe(generation)
  expect(
    (await api.request(api.base + '/history?limit=2&cursor=' + first.data.nextCursor)).statusCode,
  ).toBe(410)
  const next = repo.commit('new work', { 'news.txt': 'advance\n' })
  const rows: GraphRow[] = [...first.data.items]
  let cursor = first.data.nextCursor
  while (cursor) {
    const page = await api.history({ limit: '1', cursor })
    expect(page.generation).toBe(generation)
    expect((await api.history({ limit: '1', cursor })).data).toEqual(page.data)
    rows.push(...page.data.items)
    cursor = page.data.nextCursor
  }
  expect(rows).toEqual(full.data.items)
  expect((await api.detail(merge, generation!)).data.refs).toEqual(['refs/heads/main'])
  const fresh = await api.history()
  expect(fresh.generation).not.toBe(generation)
  expect(fresh.data.items[0].oid).toBe(next)
})

test('navigates detached worktrees and initialized submodules without opening arbitrary gitfiles', async () => {
  const parent = fixture()
  const child = fixture()
  const first = parent.commit('parent', {readme:'parent'})
  const pin = child.commit('module', {readme:'module'})
  parent.git('-c','protocol.file.allow=always','submodule','add','--',child.path,'deps/child')
  parent.git('commit','-m','Track child')
  const path = join(parent.root,'detached')
  parent.git('worktree','add','--detach',path,first)
  parent.git('-C',path,'commit','--allow-empty','-m','Detached review')
  const tip = parent.git('-C',path,'rev-parse','HEAD')
  const modulePath = join(parent.path,'deps','child')
  const api = await serve(parent.path,modulePath)
  const result = await api.request(api.base + '/navigator')
  const nav = envelopeSchema(navigatorSchema).parse(result.json()).data
  expect(nav.worktrees).toContainEqual(expect.objectContaining({branch:null,oid:tip,current:false}))
  expect(nav.submodules).toContainEqual(expect.objectContaining({name:'deps/child',oid:pin}))
  expect((await api.history()).data.items.some(row => row.oid === tip)).toBe(true)
  expect((await api.request(api.bases[1] + '/history')).statusCode).toBe(200)
  parent.git('-C',modulePath,'config','core.worktree',parent.path)
  expect((await api.request(api.bases[1] + '/history')).statusCode).not.toBe(200)
}, 15000)

test('returns parent-specific immutable comparisons and supports roots, renames and file paging', { timeout: 15000 }, async () => {
  const repo = fixture()
  const root = repo.commit('root', {
    'old.txt': 'rename me\n',
    '-space [x].txt': 'unchanged\n',
  })
  repo.git('branch', 'topic')
  repo.git('mv', 'old.txt', 'new.txt')
  const main = repo.commit('rename', { 'main.txt': 'ours\n' })
  repo.git('checkout', 'topic')
  const topic = repo.commit('theirs', { 'topic.txt': 'theirs\n' })
  repo.git('checkout', 'main')
  repo.git('merge', '--no-ff', '-m', 'merge', 'topic')
  const merge = repo.git('rev-parse', 'HEAD')
  const other = fixture()
  other.commit('different repository', { 'other.txt': 'elsewhere\n' })
  const api = await serve(repo.path, other.path)
  const { generation = '' } = await api.history()
  const detail = await api.detail(root, generation)
  expect(detail.data).toMatchObject({
    oid: root,
    parents: [],
    author: 'Fixture',
    committer: 'Fixture',
    authorOffsetMinutes: 330,
    authoredAt: '2020-01-01T14:30:00.000Z',
    message: 'root\n\nBody for root\n',
  })
  const rootPage = await api.changes(root, { generation, limit: '1' })
  expect(rootPage.generation).toBe(generation)
  expect(rootPage.data.items[0]).toMatchObject({
    kind: 'add',
    displayPath: '-space [x].txt',
  })
  const handle = rootPage.data.items[0].comparisonId
  const cursor = rootPage.data.nextCursor!
  expect((await api.request(api.bases[1] + '/diff?comparisonId=' + handle)).statusCode).toBe(400)
  expect(
    (await api.request(api.bases[1] + '/commits/' + root + '/changes?limit=1&cursor=' + cursor))
      .statusCode,
  ).toBe(410)

  const [renamed] = (await api.changes(main, { generation })).data.items.filter(
    (file) => file.kind === 'rename',
  )
  expect(renamed).toMatchObject({
    previousPath: 'old.txt',
    displayPath: 'new.txt',
  })
  expect((await api.diff(renamed.comparisonId)).data).toMatchObject({
    before: 'rename me\n',
    after: 'rename me\n',
  })

  expect((await api.detail(merge, generation)).data.parents).toEqual([main, topic])
  const first = (await api.changes(merge, { generation })).data.items
  const second = (await api.changes(merge, { generation, parent: '2' })).data.items
  expect(first.map((item) => item.displayPath)).toEqual(['topic.txt'])
  expect(second.map((item) => item.displayPath)).toEqual(['main.txt', 'new.txt'])
  expect((await api.diff(second[0].comparisonId)).data).toMatchObject({
    before: null,
    after: 'ours\n',
  })
  expect((await api.request(api.base + '/commits/' + merge + '/changes?parent=3')).statusCode).toBe(
    400,
  )
  expect((await api.request(api.base + '/commits/' + root + '/changes?parent=1')).statusCode).toBe(
    400,
  )
  expect((await api.request(api.base + '/commits/HEAD')).statusCode).toBe(400)

  repo.commit('move refs', { 'new.txt': 'live edits\n' })
  const secondPage = await api.changes(root, { limit: '1', cursor })
  expect(secondPage.generation).toBe(generation)
  expect(secondPage.data.items[0]).toMatchObject({ displayPath: 'old.txt' })
  expect(await api.diff(handle)).toMatchObject({
    generation,
    data: { before: null, after: 'unchanged\n' },
  })
})

test('supports unborn, detached and shallow HEAD without pretending boundaries are roots', async () => {
  const repo = fixture()
  const api = await serve(repo.path)
  expect((await api.history()).data).toEqual({
    items: [],
    nextCursor: null,
    upstream: null,
    head: { kind: 'unborn', branch: 'main' },
  })
  const root = repo.commit('root', { 'root.txt': 'root\n' })
  const tip = repo.commit('tip', { 'root.txt': 'tip\n' })
  repo.git('checkout', '--detach', root)
  expect((await api.history()).data).toMatchObject({
    head: { kind: 'detached', oid: root },
  })
  expect((await api.history()).data.items.find((row) => row.oid === root)?.refs).toContain('HEAD')

  repo.git('checkout', 'main')
  repo.write('.git/shallow', tip + '\n')
  expect((await api.request(api.base + '/commits/' + tip + '/changes')).statusCode).toBe(422)
  unlinkSync(join(repo.path, '.git', 'objects', root.slice(0, 2), root.slice(2)))
  const page = await api.history()
  expect(page.data.items).toMatchObject([
    { oid: tip, parents: [root], edges: [{ boundary: true, parent: root }] },
  ])
  const search = await api.request(
    api.base +
      '/search?' +
      new URLSearchParams({
        generation: page.generation!,
        mode: 'diff',
        scope: 'repository',
        query: 'tip',
      }),
  )
  expect(envelopeSchema(searchPageSchema).parse(search.json()).data).toMatchObject({
    items: [],
    incomplete: true,
    scanned: 1,
    total: 1,
  })
  expect((await api.request(api.base + '/commits/' + tip + '/changes')).statusCode).toBe(422)
  unlinkSync(join(repo.path, '.git', 'shallow'))
  expect((await api.history()).data.items).toMatchObject([
    { oid: tip, parents: [root], edges: [{ boundary: true, parent: root }] },
  ])
})

test('preserves the stored order of three merge parents and compares against the third one', async () => {
  const repo = fixture()
  const root = repo.commit('root', { 'file.txt': 'root\n' })
  const parents = []
  for (const name of ['second', 'first', 'third']) {
    repo.git('checkout', '--detach', root)
    parents.push(repo.commit(name, { 'file.txt': name + '\n' }))
  }
  const tree = repo.git('rev-parse', parents[1] + '^{tree}')
  const merge = repo.git(
    'commit-tree',
    tree,
    ...parents.flatMap((oid) => ['-p', oid]),
    '-m',
    'octopus',
  )
  repo.git('update-ref', 'refs/heads/main', merge)
  repo.git('checkout', 'main')
  const api = await serve(repo.path)
  const { data, generation } = await api.history()
  expect(data.items[0]).toMatchObject({ oid: merge, parents, outgoing: 3 })
  expect(data.items[0].edges.map((edge) => edge.parent)).toEqual(parents)
  expect((await api.detail(merge, generation!)).data.parents).toEqual(parents)
  const [changed] = (await api.changes(merge, { parent: '3' })).data.items
  expect((await api.diff(changed.comparisonId)).data).toMatchObject({
    before: 'third\n',
    after: 'first\n',
  })
})

test('serves full SHA-256 history from a registered bare repository', async () => {
  const repo = fixture()
  const bare = join(repo.root, 'sha256.git')
  repo.git('init', '--bare', '--object-format=sha256', '-b', 'main', bare)
  repo.write('tracked.txt', 'tracked\n')
  repo.git('--git-dir=' + bare, '--work-tree=' + repo.path, 'add', '--', 'tracked.txt')
  const tree = repo.git('--git-dir=' + bare, 'write-tree')
  const oid = repo.git('--git-dir=' + bare, 'commit-tree', tree, '-m', 'root')
  repo.git('--git-dir=' + bare, 'update-ref', 'refs/heads/main', oid)
  const api = await serve(bare)
  const history = await api.history()
  expect(oid).toMatch(/^[a-f0-9]{64}$/)
  expect(history.data.items).toMatchObject([{ oid, parents: [], refs: ['refs/heads/main'] }])
  const [change] = (await api.changes(oid)).data.items
  expect((await api.diff(change.comparisonId)).data).toMatchObject({
    before: null,
    after: 'tracked\n',
  })
})
