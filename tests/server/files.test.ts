import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import {
  blamePageSchema,
  changeSchema,
  checkoutSchema,
  diffSchema,
  envelopeSchema,
  fileHistoryPageSchema,
  historyPageSchema,
  pageSchema,
  revisionBlobSchema,
  treePageSchema,
} from '@repoperch/contracts'
import { createServer } from '@repoperch/server'
import { repository } from '../fixtures/repository'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})

function fixture() {
  const repo = repository()
  cleanup.push(repo.dispose)
  const tip = () => repo.git('rev-parse', 'HEAD')
  const commit = (name: string) => {
    repo.git('add', '--all')
    repo.git('commit', '-m', name)
    return tip()
  }
  return { ...repo, commit, tip }
}

async function serve(...repositories: string[]) {
  const app = await createServer({ repositories })
  cleanup.push(() => app.close())
  const inventory = '/api/v1/hosts/local/repositories'
  const request = (url: string, query: Record<string, string> = {}) =>
    app.inject({
      url: url + '?' + new URLSearchParams(query),
      headers: { host: '127.0.0.1:4317', 'x-repoperch': '1' },
    })
  const get = async (url: string, query?: Record<string, string>) => {
    const response = await request(url, query)
    expect(response.statusCode, response.body).toBe(200)
    return response.json() as unknown
  }
  const bases = envelopeSchema(pageSchema(checkoutSchema))
    .parse(await get(inventory))
    .data.items.map(({ target }) => inventory + '/' + target.repo + '/worktrees/' + target.worktree)
  const [base] = bases
  const generation = envelopeSchema(historyPageSchema).parse(
    await get(base + '/history'),
  ).generation!
  return { request, get, base, bases, generation }
}

test(
  'pins a directory, blobs and cursors without consulting edited checkout files',
  { timeout: 40_000 },
  async () => {
    const repo = fixture()
    mkdirSync(join(repo.path, 'src'))
    repo.write('src/-file [x].txt', '\ufefffirst\r\nsecond')
    repo.write('binary.bin', Buffer.from([0, 255]))
    repo.write('target.txt', '../outside.txt')
    repo.write('a-large.txt', Buffer.alloc(1024 * 1024 + 1, 65))
    repo.write(
      'z-lfs.txt',
      'version https://git-lfs.github.com/spec/v1\noid sha256:' + 'a'.repeat(64) + '\nsize 42\n',
    )
    const initial = repo.commit('initial')
    const symlink = repo.git('hash-object', '-w', '--', 'target.txt')
    repo.git('update-index', '--add', '--cacheinfo', '120000,' + symlink + ',link')
    repo.git('update-index', '--add', '--cacheinfo', '160000,' + initial + ',other-checkout')
    repo.git('commit', '-m', 'add special entries')
    const oid = repo.tip()
    const other = fixture()
    other.write('different.txt', 'different')
    const unrelated = other.commit('unrelated')
    const api = await serve(repo.path, other.path)
    const pin = { generation: api.generation, oid }
    const tree = async (query: Record<string, string> = {}) =>
      envelopeSchema(treePageSchema).parse(await api.get(api.base + '/tree', { ...pin, ...query }))
        .data
    const blob = async (pathId: string) =>
      envelopeSchema(revisionBlobSchema).parse(
        await api.get(api.base + '/blob', { ...pin, pathId }),
      ).data
    const first = await tree({ limit: '1' })
    const src = first.items[0]
    expect(src).toMatchObject({
      kind: 'tree',
      name: 'src',
      directoryPathIds: [],
    })
    const later = await tree({ limit: '1', cursor: first.nextCursor! })
    expect(later.items[0].name).toBe('a-large.txt')
    const badCursor = await api.request(api.base + '/tree', {
      ...pin,
      pathId: src.pathId,
      limit: '1',
      cursor: first.nextCursor!,
    })
    expect(badCursor.json().error.code).toBe('CURSOR_EXPIRED')
    const child = (await tree({ pathId: src.pathId })).items[0]
    expect(child).toMatchObject({
      displayPath: 'src/-file [x].txt',
      directoryPathIds: [src.pathId],
    })
    repo.write('src/-file [x].txt', 'working content only')
    expect(await blob(child.pathId)).toMatchObject({
      kind: 'text',
      text: '\ufefffirst\r\nsecond',
      bytes: 16,
    })
    const root = await tree()
    const entries = Object.fromEntries(root.items.map((entry) => [entry.name, entry]))
    expect(await blob(entries['binary.bin'].pathId)).toMatchObject({
      kind: 'binary',
      text: null,
      bytes: 2,
    })
    expect(await blob(entries['a-large.txt'].pathId)).toMatchObject({
      kind: 'large',
      text: null,
    })
    expect(await blob(entries['z-lfs.txt'].pathId)).toMatchObject({
      kind: 'lfs',
    })
    expect(await blob(entries.link.pathId)).toMatchObject({
      kind: 'symlink',
      text: '../outside.txt',
    })
    expect(await blob(entries['other-checkout'].pathId)).toMatchObject({
      kind: 'submodule',
      bytes: null,
      text: null,
    })
    for (const [url, query, code] of [
      [api.base + '/tree', { ...pin, oid: unrelated }, 'REVISION_MISSING'],
      [api.bases[1] + '/tree', { ...pin, oid: unrelated }, 'CURSOR_EXPIRED'],
      [api.base + '/blob', { ...pin, pathId: '--all' }, 'INVALID_QUERY'],
      [api.base + '/blob', { ...pin, pathId: '0'.repeat(64) }, 'PATH_MISSING'],
    ] as const)
      expect((await api.request(url, query)).json().error.code).toBe(code)
  },
)

test(
  'follows renamed paths across a clean merge, pages blame and reuses historical diffs',
  { timeout: 40_000 },
  async () => {
    const repo = fixture()
    repo.write('-old [x].txt', 'one\ntwo\nthree\nfour\n')
    const original = repo.commit('original')
    repo.git('checkout', '-b', 'topic')
    repo.git('mv', '--', '-old [x].txt', '-new [x].txt')
    repo.git('commit', '-m', 'rename')
    const rename = repo.tip()
    repo.write('-new [x].txt', 'one\ntwo revised\nthree\nfour\n')
    const edit = repo.commit('topic edit')
    repo.git('checkout', 'main')
    repo.write('main.txt', 'main change\n')
    repo.commit('main edit')
    repo.git('merge', '--no-ff', '-m', 'merge topic', 'topic')
    const merged = repo.tip()
    const api = await serve(repo.path)
    const query = { generation: api.generation, oid: merged, limit: '1' }
    const commitChange = envelopeSchema(pageSchema(changeSchema))
      .parse(
        await api.get(api.base + '/commits/' + merged + '/changes', {
          generation: api.generation,
        }),
      )
      .data.items.find((change) => change.displayPath === '-new [x].txt')!
    const pin = { ...query, pathId: commitChange.pathId }
    const timeline = async (cursor?: string) =>
      envelopeSchema(fileHistoryPageSchema).parse(
        await api.get(api.base + '/file-history', {
          ...pin,
          ...(cursor ? { cursor } : {}),
        }),
      ).data
    const first = await timeline()
    expect(first.items).toMatchObject([
      { oid: edit, subject: 'topic edit', displayPath: '-new [x].txt' },
    ])
    const second = await timeline(first.nextCursor!)
    expect(second.items).toMatchObject([
      {
        oid: rename,
        parentOid: original,
        displayPath: '-new [x].txt',
        previousPath: '-old [x].txt',
        kind: 'rename',
      },
    ])
    const last = await timeline(second.nextCursor!)
    expect(last).toMatchObject({
      items: [{ oid: original, displayPath: '-old [x].txt', kind: 'add' }],
      nextCursor: null,
    })
    const patch = envelopeSchema(diffSchema).parse(
      await api.get(api.base + '/diff', {
        comparisonId: first.items[0].comparisonId!,
      }),
    ).data
    expect(patch.hunks.flatMap((hunk) => hunk.lines)).toContainEqual(
      expect.objectContaining({ kind: 'add', text: 'two revised' }),
    )
    const blame = async (cursor?: string) =>
      envelopeSchema(blamePageSchema).parse(
        await api.get(api.base + '/blame', {
          ...pin,
          ...(cursor ? { cursor } : {}),
        }),
      ).data
    const blamed = await blame()
    expect(blamed.items).toMatchObject([
      {
        oid: original,
        line: 1,
        originalLine: 1,
        text: 'one',
        pathId: last.items[0].pathId,
        displayPath: '-old [x].txt',
      },
    ])
    expect((await blame(blamed.nextCursor!)).items).toMatchObject([
      { oid: edit, line: 2, text: 'two revised' },
    ])
  },
)
