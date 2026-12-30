import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from 'vitest'
import { createServer } from '@repoperch/server'
import {
  checkoutSchema,
  directorySchema,
  envelopeSchema,
  inspectionSchema,
  locationsSchema,
  pageSchema,
  statusSchema,
} from '@repoperch/contracts'
import { samePath } from '@repoperch/discovery'
import { partiallyStaged } from '../fixtures/repository.ts'

const prefix = '/api/v1/hosts/local'
const loopback = '127.0.0.1:4317'
const headers = { host: loopback, 'x-repoperch': '1' }
const browser = {
  ...headers,
  origin: 'http://' + loopback,
  'sec-fetch-site': 'same-origin',
}

test('discovers and forgets a real linked worktree without changing its repository', async () => {
  const fixture = partiallyStaged()
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'repoperch standalone ')))
  const linked = join(realpathSync(fixture.root), 'linked')
  fixture.git('worktree', 'add', '-b', 'review', linked)
  const index = join(fixture.path, '.git', 'index')
  const beforeIndex = readFileSync(index)
  const beforeRefs = fixture.git('show-ref')
  const launch = (addStartupRepositories = false) =>
    createServer({
      repositories: [fixture.path, join(fixture.root, 'missing')],
      localDataDirectory: state,
      addStartupRepositories,
    })
  let app: Awaited<ReturnType<typeof launch>> | undefined

  try {
    app = await launch()
    const get = async (path: string) => {
      const result = await app!.inject({ url: prefix + path, headers })
      expect(result.statusCode, result.body).toBe(200)
      return result.json()
    }
    const post = async (path: string, payload: object) => {
      const result = await app!.inject({
        url: prefix + path,
        method: 'POST',
        headers: browser,
        payload,
      })
      expect(result.statusCode, result.body).toBe(200)
      return result.json()
    }
    const inventory = async () =>
      envelopeSchema(pageSchema(checkoutSchema)).parse(await get('/repositories')).data.items
    const [seed] = await inventory()
    expect(seed.target.host).toBe('local')
    const { items } = envelopeSchema(locationsSchema).parse(await get('/locations')).data
    expect(
      items.some(({ displayPath }) => samePath(displayPath, realpathSync(homedir()))),
    ).toBe(true)
    const parent = items.find(({ displayPath }) =>
      samePath(displayPath, realpathSync(fixture.root)),
    )
    const folder = envelopeSchema(directorySchema).parse(
      await post('/browse', { handle: parent!.handle }),
    ).data
    const main = folder.items.find(({ name }) => name === basename(fixture.path))
    expect(main?.candidate).toBe(true)
    const inspection = envelopeSchema(inspectionSchema).parse(
      await post('/inspect', { handle: main!.handle }),
    ).data
    const linkedFolder = inspection.linked.find((item) => samePath(item.displayPath, linked))
    const worktree = envelopeSchema(checkoutSchema).parse(
      await post('/register', { handle: linkedFolder!.handle }),
    ).data
    expect(worktree.target.repo).toEqual(seed.target.repo)
    expect(worktree.target.worktree).not.toBe(seed.target.worktree)
    const targetPath = `/repositories/${worktree.target.repo}/worktrees/${worktree.target.worktree}`
    expect(
      envelopeSchema(statusSchema).parse(await get(targetPath + '/status')).data.counts
        .distinct,
    ).toBe(0)
    expect(await inventory()).toEqual([seed, worktree])

    await app.close()
    app = await launch()
    expect(await inventory()).toEqual([seed, worktree])
    await post('/forget', { target: worktree.target })
    expect(
      (await app.inject({ url: prefix + targetPath + '/status', headers })).statusCode,
    ).toBe(404)
    await post('/forget', { target: seed.target })
    await app.close()
    app = await launch()
    expect(await inventory()).toEqual([])
    await app.close()
    app = await launch(true)
    expect(await inventory()).toEqual([seed])
    expect(readFileSync(index)).toEqual(beforeIndex)
    expect(fixture.git('show-ref')).toBe(beforeRefs)
  } finally {
    await app?.close()
    fixture.dispose()
    rmSync(state, { recursive: true, force: true })
  }
}, 30_000)

test('protects standalone discovery routes with loopback request checks', async () => {
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'repoperch standalone ')))
  const app = await createServer({
    repositories: [],
    localDataDirectory: state,
  })
  try {
    const send = (requestHeaders: Record<string, string>, route = '/browse') =>
      app.inject({
        url: prefix + route,
        method: 'POST',
        payload: JSON.stringify({ handle: 'expired' }),
        headers: { 'content-type': 'application/json', ...requestHeaders },
      })
    expect((await send({ ...browser, host: 'example.test' })).statusCode).toBe(403)
    expect((await send({ ...browser, origin: 'http://example.test' })).statusCode).toBe(403)
    expect((await send({ ...browser, origin: 'http://127.0.0.1:5099' })).statusCode).toBe(403)
    expect((await send({ ...browser, 'sec-fetch-site': 'same-site' })).statusCode).toBe(403)
    expect((await send({ ...browser, 'x-repoperch': '' })).statusCode).toBe(403)
    expect((await send({ ...browser, 'content-type': 'text/plain' })).statusCode).toBe(403)
    expect((await send(browser, '/repositories')).statusCode).toBe(405)
    expect((await send(browser)).statusCode).toBe(410)
    expect(
      (
        await app.inject({
          url: prefix + '/locations',
          headers: { host: loopback },
        })
      ).statusCode,
    ).toBe(403)
  } finally {
    await app.close()
    rmSync(state, { recursive: true, force: true })
  }
})
