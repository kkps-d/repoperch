import { afterEach, describe, expect, test, vi } from 'vitest'
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from '@repoperch/server'
import {
  changeSchema,
  checkoutSchema,
  diffSchema,
  envelopeSchema,
  pageSchema,
  statusSchema,
  type Target,
} from '@repoperch/contracts'
import { partiallyStaged, repository } from '../fixtures/repository'
import { discover, gitReader, type Git } from '../../packages/server/git/index'
import { scan } from '../../packages/server/changes/status'

test('retries unstable index scans and bounds retries during sustained edits', async () => {
  const repo = fixture(true)
  const git = await gitReader()
  const target = await discover(git, repo.path)
  let scans = 0
  let edits = 1
  const concurrent = Object.assign(
    async (...args: Parameters<Git>) => {
      const output = await git(...args)
      if (args[1][0] === 'status' && ++scans <= edits) {
        repo.write('agent.txt', 'edit ' + scans)
        repo.git('add', 'agent.txt')
      }
      return output
    },
    { configKeys: git.configKeys, worktreePaths: git.worktreePaths },
  )
  const stable = await scan(concurrent, target)
  expect(scans).toBe(2)
  expect(stable.status.counts.staged).toBe(2)
  edits = 10
  await expect(scan(concurrent, target)).rejects.toMatchObject({ code: 'BUSY' })
  expect(scans).toBe(5)
}, 15000)

const inventory = '/api/v1/hosts/local/repositories'
const headers = { host: '127.0.0.1:4317', 'x-repoperch': '1' }
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!()
})
function fixture(partial = false) {
  const repo = partial ? partiallyStaged() : repository()
  cleanup.push(repo.dispose)
  return repo
}
function prefix(t: Target) {
  return inventory + '/' + t.repo + '/worktrees/' + t.worktree
}
async function serve(...repositories: string[]) {
  const app = await createServer({ repositories })
  cleanup.push(() => app.close())
  async function get(url: string) {
    const response = await app.inject({ headers, url })
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200)
    return response.json()
  }
  const checkouts = envelopeSchema(pageSchema(checkoutSchema)).parse(await get(inventory)).data
    .items
  const base = prefix(checkouts[0].target)
  const status = async () => envelopeSchema(statusSchema).parse(await get(base + '/status')).data
  const changes = async (snapshot: string, side: string) =>
    envelopeSchema(pageSchema(changeSchema)).parse(
      await get(base + '/changes?' + new URLSearchParams({ snapshot, side })),
    ).data.items
  const diffUrl = (comparisonId: string) => base + '/diff?' + new URLSearchParams({ comparisonId })
  const diff = async (id: string) => envelopeSchema(diffSchema).parse(await get(diffUrl(id))).data
  return { app, get, checkouts, base, status, changes, diff, diffUrl }
}

describe('Git read service', () => {
  test('honors host line endings for working files and gives the checkout precedence', async () => {
    const repo = fixture()
    repo.write('file.txt', 'one\ntwo\n')
    repo.git('add', 'file.txt')
    repo.git('commit', '-m', 'LF in the index')
    unlinkSync(join(repo.path, 'file.txt'))
    repo.git('-c', 'core.autocrlf=true', 'checkout', '--', 'file.txt')
    repo.write('.gitattributes', '*.txt filter=ignored\n')
    repo.git('add', '.gitattributes')
    repo.git('commit', '-m', 'Filter attribute')
    repo.write(
      '../.gitconfig',
      '[core]\n autocrlf = true\n[filter "ignored"]\n clean = false\n required = true\n',
    )
    vi.stubEnv('HOME', repo.root)
    vi.stubEnv('XDG_CONFIG_HOME', repo.root)
    try {
      const api = await serve(repo.path)
      expect((await api.status()).counts.distinct).toBe(0)
      repo.git('config', 'core.autocrlf', 'false')
      expect((await api.status()).counts.unstaged).toBe(1)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  test('distinguishes clean, busy, and bare checkouts', async () => {
    const repo = fixture()
    const api = await serve(repo.path)
    expect((await api.status()).counts.distinct).toBe(0)
    repo.write('.git/index.lock', '')
    expect((await api.app.inject({ headers, url: api.base + '/status' })).statusCode).toBe(409)
    const bare = join(repo.root, 'mirror.git')
    repo.git('init', '--bare', bare)
    const mirror = await serve(bare)
    expect(mirror.checkouts[0].bare).toBe(true)
    expect((await mirror.app.inject({ headers, url: mirror.base + '/status' })).statusCode).toBe(
      422,
    )
  })

  test('paginates changes without duplicates and gates large previews', async () => {
    const repo = fixture()
    for (let n = 0; n < 5; n++) repo.write(n + '.txt', 'hello')
    repo.write('large.txt', 'line\n'.repeat(10001))
    const api = await serve(repo.path)
    const { snapshot } = await api.status()
    const query = new URLSearchParams({ side: 'unstaged', snapshot, limit: '2' })
    const names: string[] = []
    for (let n = 0; n < 3; n++) {
      const { items, nextCursor } = pageSchema(changeSchema).parse(
        (await api.get(api.base + '/changes?' + query)).data,
      )
      names.push(...items.map((item) => item.displayPath))
      if (nextCursor) query.set('cursor', nextCursor)
      else break
    }
    expect(new Set(names).size).toBe(6)
    const files = await api.changes(snapshot, 'unstaged')
    const id = files.find((f) => f.displayPath === 'large.txt')!.comparisonId
    expect(await api.diff(id)).toMatchObject({ kind: 'large', truncated: true, after: null })
    expect((await api.get(api.diffUrl(id) + '&size=expanded')).data).toMatchObject({
      kind: 'text',
      truncated: false,
    })
  })

  test('rechecks local Git configuration before reading changes', async () => {
    const repo = fixture()
    const api = await serve(repo.path)
    await api.status()
    repo.git('config', 'filter.fixture.clean', 'false')
    const response = await api.app.inject({ url: api.base + '/status', headers })
    expect(response.statusCode).toBe(422)
    expect(response.body).not.toContain(repo.path)
  })
  test('reads HEAD, index and disk independently without updating index or refs', async () => {
    const repo = fixture(true)
    const indexPath = join(repo.path, '.git', 'index')
    const index = readFileSync(indexPath)
    const refs = repo.git('show-ref')
    const api = await serve(repo.path)
    const status = await api.status()
    expect(status.head).toMatchObject({ kind: 'branch', branch: 'main' })
    expect(status.counts).toEqual({ distinct: 2, staged: 1, unstaged: 2, conflicts: 0 })
    const [staged] = await api.changes(status.snapshot, 'staged')
    const files = await api.changes(status.snapshot, 'unstaged')
    const working = files.find((f) => f.kind === 'modify')!
    expect(working.pathId).toBe(staged.pathId)
    expect(await api.diff(staged.comparisonId)).toMatchObject({
      before: 'committed version\n',
      after: 'index version\n',
    })
    expect(await api.diff(working.comparisonId)).toMatchObject({
      before: 'index version\n',
      after: 'working version\n',
    })
    const untracked = files.find((f) => f.kind === 'untracked')!
    expect(await api.diff(untracked.comparisonId)).toMatchObject({
      before: null,
      after: 'not staged\n',
    })
    expect(readFileSync(indexPath)).toEqual(index)
    expect(existsSync(indexPath + '.lock')).toBe(false)
    expect(repo.git('show-ref')).toBe(refs)
    repo.write('file with spaces.txt', 'changed version\n')
    expect(
      (await api.app.inject({ headers, url: api.diffUrl(working.comparisonId) })).statusCode,
    ).toBe(409)
    expect((await api.status()).snapshot).not.toBe(status.snapshot)
  })

  test('handles unborn branches, literal paths, binary files, and ignored files', async () => {
    const repo = fixture()
    const name = '-hello [a] #λ.txt'
    repo.write(name, 'first line\nsecond')
    repo.write('.gitignore', 'ignored.txt\n')
    repo.git('add', '--all')
    repo.write('ignored.txt', 'ignored')
    repo.write('data.bin', Buffer.from([1, 0, 2, 3]))
    const api = await serve(repo.path)
    const { head, snapshot } = await api.status()
    expect(head).toEqual({ kind: 'unborn', branch: 'main' })
    const files = await api.changes(snapshot, 'staged')
    const first = files.find((f) => f.displayPath === name)!
    expect(await api.diff(first.comparisonId)).toMatchObject({
      before: null,
      after: 'first line\nsecond',
    })
    const list = await api.changes(snapshot, 'unstaged')
    expect(list).toHaveLength(1)
    expect((await api.diff(list[0].comparisonId)).kind).toBe('binary')
  })

  test('previews bounded raster content from commits, the index and the working tree', async () => {
    const repo = fixture()
    const original =
      'iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAYAAAB3AH1ZAAAAJElEQVR4nO3OIQEAAAwEoetf+hdjBoGn1T4lICAgICAgsOfAAdkA/C6VBtp+AAAAAElFTkSuQmCC'
    const replacement =
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAgCAYAAAAbifjMAAAAIElEQVR4nGNg+E8hHDVg1IBRA0YNGDVg1IBRA/4PMwMAvNL8LmJCNAYAAAAASUVORK5CYII='
    const oldImage = { mediaType: 'image/png', width: 32, height: 16, base64: original }
    const newImage = { mediaType: 'image/png', width: 16, height: 32, base64: replacement }
    const path = 'design.data'
    repo.write(path, Buffer.from(original, 'base64'))
    repo.git('add', path)
    repo.git('commit', '-m', 'Add design image')
    const root = repo.git('rev-parse', 'HEAD')
    repo.write(path, Buffer.from(replacement, 'base64'))
    repo.git('add', path)
    repo.write(path, Buffer.from(original, 'base64'))
    const api = await serve(repo.path)

    const commit = await api.get(api.base + '/commits/' + root + '/changes')
    const [added] = pageSchema(changeSchema).parse(commit.data).items
    expect(await api.diff(added.comparisonId)).toMatchObject({
      kind: 'image',
      images: { left: null, right: oldImage },
    })
    const { snapshot } = await api.status()
    const [index] = await api.changes(snapshot, 'staged')
    const [working] = await api.changes(snapshot, 'unstaged')
    expect(await api.diff(index.comparisonId)).toMatchObject({
      kind: 'image',
      images: { left: oldImage, right: newImage },
      hunks: [],
      before: null,
      after: null,
    })
    expect(await api.diff(working.comparisonId)).toMatchObject({
      kind: 'image',
      images: { left: newImage, right: oldImage },
    })

    unlinkSync(join(repo.path, path))
    const latest = await api.status()
    const [removed] = await api.changes(latest.snapshot, 'unstaged')
    expect(await api.diff(removed.comparisonId)).toMatchObject({
      kind: 'image',
      images: { left: newImage, right: null },
    })
  }, 15000)

  test('resolves rename endpoints, deletions and detached HEAD', async () => {
    const repo = fixture()
    repo.write('old.txt', 'old name\n')
    repo.write('gone.txt', 'deleted\n')
    repo.git('add', '--all')
    repo.git('commit', '-m', 'base')
    repo.git('checkout', '--detach')
    repo.git('mv', 'old.txt', 'renamed.txt')
    unlinkSync(join(repo.path, 'gone.txt'))
    const api = await serve(repo.path)
    const { snapshot, head } = await api.status()
    expect(head.kind).toBe('detached')
    const [renamed] = await api.changes(snapshot, 'staged')
    expect(renamed).toMatchObject({
      previousPath: 'old.txt',
      displayPath: 'renamed.txt',
      kind: 'rename',
    })
    expect(await api.diff(renamed.comparisonId)).toMatchObject({
      before: 'old name\n',
      after: 'old name\n',
    })
    const [removed] = await api.changes(snapshot, 'unstaged')
    expect(await api.diff(removed.comparisonId)).toMatchObject({ before: 'deleted\n', after: null })
  })

  test('resolves only registered checkouts and scopes comparison handles to one worktree', async () => {
    const repo = fixture(true)
    const child = join(repo.path, 'child')
    mkdirSync(child)
    const sibling = join(repo.root, 'sibling')
    repo.git('worktree', 'add', '--detach', sibling, 'HEAD')
    const one = await serve(child)
    expect(one.checkouts).toHaveLength(1)
    const api = await serve(repo.path, sibling)
    expect(api.checkouts).toHaveLength(2)
    const [a, b] = api.checkouts.map((c) => c.target)
    expect(a).toEqual(one.checkouts[0].target)
    expect(b.repo).toBe(a.repo)
    expect(b.worktree).not.toBe(a.worktree)
    const [file] = await api.changes((await api.status()).snapshot, 'staged')
    const url = api.diffUrl(file.comparisonId).replace(api.base, prefix(b))
    expect((await api.app.inject({ url, headers })).statusCode).toBeGreaterThanOrEqual(400)
  })

  test('reports merge conflicts and allows inspection of both index stages', async () => {
    const repo = fixture()
    function commit(text: string) {
      repo.write('conflict.txt', text + '\n')
      repo.git('add', '--all')
      repo.git('commit', '-m', text)
    }
    commit('base')
    repo.git('checkout', '-b', 'topic')
    commit('theirs')
    repo.git('checkout', 'main')
    commit('ours')
    expect(() => repo.git('merge', 'topic')).toThrow()
    const api = await serve(repo.path)
    const status = await api.status()
    expect(status.counts.conflicts).toBe(1)
    expect(status.operation).toMatch(/merge/i)
    const [conflict] = await api.changes(status.snapshot, 'conflict')
    expect(conflict.kind).toBe('conflict')
    const pair = conflict.conflictPairs!.find(
      (p) => /ours/i.test(p.left) && /theirs/i.test(p.right),
    )!
    expect(await api.diff(pair.comparisonId)).toMatchObject({ before: 'ours\n', after: 'theirs\n' })
  })

  test('rejects unapproved origins, hosts, write methods and raw path arguments', async () => {
    const repo = fixture()
    const { app, base } = await serve(repo.path)
    for (const h of [
      { host: headers.host },
      { ...headers, origin: 'https://example.org' },
      { ...headers, host: 'example.org' },
    ]) {
      expect((await app.inject({ url: inventory, headers: h })).statusCode).toBe(403)
    }
    expect((await app.inject({ url: inventory, headers, method: 'POST' })).statusCode).toBe(405)
    expect((await app.inject({ url: base + '/status?path=outside', headers })).statusCode).toBe(400)
    expect(
      (await app.inject({ url: base + '/diff?comparisonId=unissued', headers })).statusCode,
    ).toBeGreaterThanOrEqual(400)
  })
})
