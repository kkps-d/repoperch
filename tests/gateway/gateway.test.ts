import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { request as https } from 'node:https'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, parse, relative, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, test } from 'vitest'
import { WebSocket } from 'ws'
import {
  avatarHashesSchema,
  checkoutSchema,
  cloneGroupsSchema,
  directorySchema,
  envelopeSchema,
  historyPageSchema,
  comparePageSchema,
  compareWorkingPageSchema,
  statisticsSchema,
  searchPageSchema,
  treePageSchema,
  revisionBlobSchema,
  fileHistoryPageSchema,
  blamePageSchema,
  locationsSchema,
  pairingSchema,
  sessionSchema,
  type Target,
} from '@repoperch/contracts'
import { pairAgent, runAgent } from '../../packages/agent/index.ts'
import { certificateRequest, loadIdentity } from '../../packages/agent/identity/enrollment.ts'
import { hashPassword } from '../../packages/gateway/auth/password.ts'
import { createGateway } from '../../packages/gateway/index.ts'
import { openStore } from '../../packages/gateway/storage/store.ts'
import { blue } from '../fixtures/review-fixture.ts'
import { repository } from '../fixtures/repository.ts'

const api = '/api/v1'
const password = 'a password for integration tests'
const targetPath = (target: Target) =>
  `/hosts/${target.host}/repositories/${target.repo}/worktrees/${target.worktree}`

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback port.')
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return address.port
}

async function gatewayFixture() {
  const root = mkdtempSync(join(tmpdir(), 'repoperch-gateway-'))
  const directory = join(root, 'data')
  const store = openStore(directory)
  store.createOwner('owner', await hashPassword(password))
  store.close()
  const publicUrl = 'https://127.0.0.1:' + (await freePort())
  const agentPort = await freePort()
  let gateway = createGateway({ directory, publicUrl, agentPort })
  try {
    await gateway.listen()
  } catch (error) {
    await gateway.close()
    rmSync(root, { recursive: true, force: true })
    throw error
  }
  const ca = readFileSync(gateway.caPath, 'utf8')
  let cookie: string | undefined
  let csrf: string | undefined

  function send(
    path: string,
    options: {
      method?: string
      data?: unknown
      trusted?: boolean
      headers?: Record<string, string>
    } = {},
  ) {
    const { method = 'GET', data, trusted = true, headers } = options
    const body = data === undefined ? undefined : JSON.stringify(data)
    return new Promise<{
      status: number
      headers: import('node:http').IncomingHttpHeaders
      body: unknown
    }>((resolve, reject) => {
      const request = https(
        publicUrl + path,
        {
          method,
          ca: trusted ? ca : undefined,
          servername: '',
          agent: false,
          headers: {
            'X-RepoPerch': '1',
            ...(cookie ? { Cookie: cookie } : {}),
            ...(method !== 'GET' && path !== api + '/pair' ? { Origin: publicUrl } : {}),
            ...(csrf ? { 'X-RepoPerch-CSRF': csrf } : {}),
            ...(body
              ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
              : {}),
            ...headers,
          },
        },
        (response) => {
          const parts: string[] = []
          response.setEncoding('utf8')
          response.on('data', (part: string) => parts.push(part))
          response.on('error', reject)
          response.on('end', () =>
            resolve({
              status: response.statusCode!,
              headers: response.headers,
              body: JSON.parse(parts.join('')) as unknown,
            }),
          )
        },
      )
      request.once('error', reject)
      request.end(body)
    })
  }
  function stream(target: Target) {
    return new Promise<{ text: () => string; closed: Promise<void>; stop: () => void }>(
      (resolve, reject) => {
        const request = https(
          publicUrl + api + targetPath(target) + '/events',
          {
            ca,
            agent: false,
            headers: { 'X-RepoPerch': '1', Cookie: cookie! },
          },
          (response) => {
            expect(response.statusCode).toBe(200)
            let received = ''
            response.setEncoding('utf8')
            response.on('data', (part: string) => {
              received += part
            })
            response.on('error', () => {})
            const closed = new Promise<void>((done) => response.once('close', done))
            resolve({ text: () => received, closed, stop: () => request.destroy() })
          },
        )
        request.once('error', reject)
        request.end()
      },
    )
  }
  return {
    directory,
    publicUrl,
    root,
    send,
    stream,
    ca,
    async login() {
      const auth = await send(api + '/session', {
        method: 'POST',
        data: { username: 'owner', password },
      })
      expect(auth.status).toBe(200)
      const set = auth.headers['set-cookie']?.[0] ?? ''
      expect(set).toMatch(
        /^__Host-repoperch=[a-f0-9]{64}; .*Path=\/; Secure; HttpOnly; SameSite=Strict$/,
      )
      cookie = set.split(';')[0]
      csrf = envelopeSchema(sessionSchema).parse(auth.body).data.session!.csrfToken
    },
    async pairing() {
      const result = await send(api + '/pairings', { method: 'POST' })
      expect(result.status).toBe(200)
      return envelopeSchema(pairingSchema).parse(result.body).data
    },
    async restart() {
      await gateway.close()
      const previous = gateway.fingerprint
      gateway = createGateway({ directory, publicUrl, agentPort })
      await gateway.listen()
      expect(gateway.fingerprint).toBe(previous)
    },
    async close() {
      await gateway.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

test('uses a trusted IP certificate and secures owner, pairing, and device renewal', async () => {
  const fixture = await gatewayFixture()
  try {
    const { send, root, ca } = fixture
    await expect(send('/health', { trusted: false })).rejects.toMatchObject({
      code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    })
    expect((await send('/health')).status).toBe(200)
    expect((await send(api + '/hosts')).status).toBe(401)
    expect((await send(api + '/clone-groups')).status).toBe(401)
    expect((await send(api + '/session', { headers: { Host: 'localhost' } })).status).toBe(403)
    expect(
      (
        await send(api + '/session', {
          method: 'POST',
          headers: { Origin: 'https://elsewhere.invalid' },
          data: { username: 'owner', password },
        })
      ).status,
    ).toBe(403)
    await fixture.login()
    expect(
      (await send(api + '/pairings', { method: 'POST', headers: { 'X-RepoPerch-CSRF': '' } }))
        .status,
    ).toBe(403)
    const pairing = await fixture.pairing()
    const options = { ...pairing, stateDirectory: join(root, 'agent'), name: 'fixture node' }
    await expect(pairAgent({ ...options, fingerprint: '00'.repeat(32) })).rejects.toThrow(
      /fingerprint differs/,
    )
    const { hostId } = await pairAgent(options)
    const identity = await loadIdentity(options.stateDirectory)
    await expect(pairAgent({ ...options, stateDirectory: join(root, 'replay') })).rejects.toThrow(
      /HTTP 403/,
    )
    const anonymous = new WebSocket(identity.agentUrl, { ca })
    const denied = once(anonymous, 'error')
    await denied
    const ws = new WebSocket(identity.agentUrl, {
      ca,
      cert: identity.certificate,
      key: identity.key,
    })
    try {
      await once(ws, 'open')
      const ready = once(ws, 'message')
      ws.send(JSON.stringify({ type: 'hello', version: 1, inventory: [] }))
      expect(JSON.parse(String((await ready)[0]))).toEqual({ type: 'ready', version: 1 })
      const renewed = once(ws, 'message')
      const id = randomUUID()
      ws.send(JSON.stringify({ type: 'renew', id, csr: certificateRequest(identity.key) }))
      const result = JSON.parse(String((await renewed)[0]))
      expect(result).toMatchObject({
        type: 'result',
        status: 200,
        id,
        body: { certificate: expect.any(String) },
      })
      expect(result.body.certificate).not.toBe(identity.certificate)
      const replacement = new WebSocket(identity.agentUrl, {
        ca,
        cert: result.body.certificate,
        key: identity.key,
      })
      try {
        await once(replacement, 'open')
        const closed = once(ws, 'close')
        const welcome = once(replacement, 'message')
        replacement.send(JSON.stringify({ type: 'hello', version: 1, inventory: [] }))
        await welcome
        await closed
        const revoked = once(replacement, 'close')
        expect((await send(api + '/hosts/' + hostId, { method: 'DELETE' })).status).toBe(200)
        await revoked
        const retry = new WebSocket(identity.agentUrl, {
          ca,
          cert: result.body.certificate,
          key: identity.key,
        })
        const rejected = once(retry, 'error')
        await expect(rejected).resolves.toEqual([
          expect.objectContaining({ message: 'Unexpected server response: 403' }),
        ])
      } finally {
        replacement.terminate()
      }
    } finally {
      ws.terminate()
    }
  } finally {
    await fixture.close()
  }
}, 30_000)

async function folderHandle(
  fixture: Awaited<ReturnType<typeof gatewayFixture>>,
  host: string,
  local: string,
) {
  const path = realpathSync(local)
  const root = parse(path).root
  const base = api + '/hosts/' + host
  const locations = await fixture.send(base + '/locations')
  expect(locations.status).toBe(200)
  let handle = envelopeSchema(locationsSchema)
    .parse(locations.body)
    .data.items.find(({ displayPath }) => displayPath.toLowerCase() === root.toLowerCase())?.handle
  for (const name of relative(root, path).split(sep)) {
    expect(handle, `directory entry ${name} in ${path}`).toBeDefined()
    let cursor: string | undefined
    let next: string | null | undefined
    let restarts = 0
    do {
      const response = await fixture.send(base + '/browse', {
        method: 'POST',
        data: { handle, hidden: true, cursor },
      })
      // Parallel fixtures can change the system temp directory between pages.
      if (cursor && response.status === 410 && restarts++ < 3) {
        cursor = undefined
        continue
      }
      expect(response.status).toBe(200)
      const listing = envelopeSchema(directorySchema).parse(response.body).data
      next = listing.items.find((entry) => entry.name.toLowerCase() === name.toLowerCase())?.handle
      cursor = listing.nextCursor ?? undefined
      if (!cursor) break
    } while (!next)
    expect(next, `missing folder ${name} under ${root} while navigating ${path}`).toBeTruthy()
    handle = next ?? undefined
  }
  expect(handle).toBeDefined()
  return handle!
}

test('routes two real Git agents independently and persists offline registrations', async () => {
  const fixture = await gatewayFixture()
  const repos = [repository('app'), repository('app')]
  const stopping = [new AbortController(), new AbortController()]
  const running: Promise<void>[] = []
  try {
    await fixture.login()
    const targets: Target[] = []
    for (const [index, repo] of repos.entries()) {
      repo.git('commit', '--allow-empty', '-m', 'Empty root')
      const subject = 'initial change on host ' + index
      repo.write('app.txt', subject)
      repo.git('add', '.')
      repo.git('commit', '-m', subject)
      const stateDirectory = join(fixture.root, 'agent-' + index)
      const { hostId } = await pairAgent({
        ...(await fixture.pairing()),
        stateDirectory,
        name: 'node ' + index,
      })
      let onConnect!: () => void
      const connected = new Promise<void>((resolve) => {
        onConnect = resolve
      })
      running.push(
        runAgent({
          stateDirectory,
          signal: stopping[index].signal,
          log: (message) => {
            if (message === 'Connected to the gateway.') onConnect()
          },
        }),
      )
      await connected
      const handle = await folderHandle(fixture, hostId, repo.path)
      const result = await fixture.send(api + '/hosts/' + hostId + '/register', {
        method: 'POST',
        data: { handle },
      })
      expect(result.status).toBe(200)
      const checkout = envelopeSchema(checkoutSchema).parse(result.body).data
      expect(checkout.name).toBe('app')
      targets.push(checkout.target)
    }
    const [first, second] = targets
    expect(first.host).not.toBe(second.host)
    const navigator = await fixture.send(api + targetPath(first) + '/navigator')
    expect(navigator.status).toBe(200)
    expect(navigator.body).toMatchObject({
      target: first,
      data: { worktrees: [expect.objectContaining({ main: true, current: true })] },
    })
    const chapters = await Promise.all(
      targets.map((target) => fixture.send(api + targetPath(target) + '/history')),
    )
    for (const [index, chapter] of chapters.entries()) {
      expect(chapter.status).toBe(200)
      const { generation, data } = envelopeSchema(historyPageSchema).parse(chapter.body)
      expect(data.items[0].subject).toBe('initial change on host ' + index)
      const query = new URLSearchParams({
        generation: generation!,
        mode: 'diff',
        scope: 'repository',
        query: 'host ' + index,
      })
      const search = await fixture.send(api + targetPath(targets[index]) + '/search?' + query)
      expect(envelopeSchema(searchPageSchema).parse(search.body).data.items).toEqual([
        expect.objectContaining({ subject: 'initial change on host ' + index, paths: ['app.txt'] }),
      ])
      const pin = new URLSearchParams({ generation: generation!, oid: data.items[0].oid })
      const base = api + targetPath(targets[index])
      const avatarQuery = new URLSearchParams({ generation: generation!, oids: data.items[0].oid })
      const avatars = await fixture.send(base + '/avatars?' + avatarQuery)
      expect(avatars.status).toBe(200)
      const hashes = envelopeSchema(avatarHashesSchema).parse(avatars.body).data
      expect(hashes[data.items[0].oid]).toMatch(/^[a-f0-9]{64}$/)
      const comparison = new URLSearchParams({
        generation: generation!,
        from: data.items[1].oid,
        to: data.items[0].oid,
        mode: 'direct',
      })
      const response = await fixture.send(base + '/compare?' + comparison)
      const compared = envelopeSchema(comparePageSchema).parse(response.body).data
      expect(compared.status).toBe('ready')
      expect(compared.items).toHaveLength(1)
      expect(compared.items[0]).toMatchObject({
        displayPath: 'app.txt',
        kind: 'add',
      })
      const diff = await fixture.send(base + '/diff?comparisonId=' + compared.items[0].comparisonId)
      expect(diff.status).toBe(200)
      expect(JSON.stringify(diff.body)).toContain(data.items[0].subject)
      const tree = await fixture.send(base + '/tree?' + pin)
      const entry = envelopeSchema(treePageSchema).parse(tree.body).data.items[0]
      expect(entry.name).toBe('app.txt')
      pin.set('pathId', entry.pathId)
      const blob = await fixture.send(base + '/blob?' + pin)
      const history = await fixture.send(base + '/file-history?' + pin)
      const blame = await fixture.send(base + '/blame?' + pin)
      expect(envelopeSchema(revisionBlobSchema).parse(blob.body).data.text).toBe(
        data.items[0].subject,
      )
      expect(envelopeSchema(fileHistoryPageSchema).parse(history.body).data.items[0].oid).toBe(
        data.items[0].oid,
      )
      expect(envelopeSchema(blamePageSchema).parse(blame.body).data.items[0].text).toBe(
        data.items[0].subject,
      )
      const other = api + targetPath(targets[1 - index])
      const statistics = await fixture.send(base + '/statistics')
      expect(envelopeSchema(statisticsSchema).parse(statistics.body).data.total).toBe(2)
      if (index === 1) {
        repos[index].write('swatch.png', blue)
        repos[index].git('add', 'swatch.png')
        const local = '/compare-working?' + new URLSearchParams({
          generation: generation!,
          from: data.items[0].oid,
        })
        const changes = await fixture.send(base + local)
        const { items, snapshot } = envelopeSchema(compareWorkingPageSchema).parse(changes.body).data
        expect(items).toMatchObject([{ displayPath: 'swatch.png', kind: 'add' }])
        const image = await fixture.send(base + '/diff?comparisonId=' + items[0].comparisonId)
        expect(image.body).toMatchObject({
          generation: snapshot,
          data: { kind: 'image', images: { left: null, right: { width: 100, height: 80 } } },
        })
        expect((await fixture.send(other + local)).status).toBe(410)
      }
      expect((await fixture.send(other + '/compare?' + comparison)).status).toBe(410)
      expect((await fixture.send(other + '/blob?' + pin)).status).toBe(410)
    }
    const wrong = { ...first, host: second.host }
    expect((await fixture.send(api + targetPath(wrong) + '/status')).status).toBe(404)
    const groupPath = api + '/clone-groups'
    const members = targets.map(({ host, repo }, index) => ({
      host,
      repo,
      branch: index ? 'release' : 'main',
      remote: null,
      match: null,
    }))
    const data = { revision: 0, groups: [{ id: 'app', members }], dismissed: [] }
    const save = (value: unknown) => fixture.send(groupPath, { method: 'PUT', data: value })
    expect(
      (
        await fixture.send(groupPath, {
          method: 'PUT',
          data,
          headers: { 'X-RepoPerch-CSRF': 'wrong' },
        })
      ).status,
    ).toBe(403)
    expect(
      (await save({ ...data, groups: [{ id: 'invalid', members: [members[0], members[0]] }] }))
        .status,
    ).toBe(400)
    expect(
      (
        await save({
          ...data,
          groups: [{ id: 'invalid', members: [members[0], { ...members[1], repo: 'missing' }] }],
        })
      ).status,
    ).toBe(404)
    expect((await save(data)).status).toBe(200)
    expect((await save(data)).status).toBe(409)
    await fixture.restart()
    expect(
      envelopeSchema(cloneGroupsSchema).parse((await fixture.send(groupPath)).body).data,
    ).toEqual({ ...data, revision: 1 })
    // Reconnect includes jittered backoff and a fresh TLS handshake.
    for (const target of targets) {
      await expect
        .poll(async () => (await fixture.send(api + targetPath(target) + '/status')).status, {
          timeout: 8000,
        })
        .toBe(200)
    }
    stopping[1].abort()
    await running[1]
    await expect
      .poll(async () => (await fixture.send(api + targetPath(second) + '/status')).status)
      .toBe(503)
    expect((await fixture.send(api + targetPath(second) + '/clones?branch=main')).status).toBe(503)
    expect((await fixture.send(api + targetPath(first) + '/clones?branch=main')).status).toBe(200)
    const offlineInventory = await fixture.send(api + '/hosts/' + second.host + '/repositories')
    expect(offlineInventory.body).toMatchObject({ data: { items: [{ target: second }] } })
    expect((await fixture.send(api + '/hosts/' + second.host, { method: 'DELETE' })).status).toBe(
      200,
    )
    expect((await fixture.send(groupPath)).body).toMatchObject({
      data: { revision: 2, groups: [], dismissed: [] },
    })
    const sse = await fixture.stream(first)
    try {
      await expect.poll(sse.text).toContain('event: invalidation')
      repos[0].write('app.txt', 'working copy edit')
      await expect.poll(sse.text).toMatch(/"areas":\["paths","status"\]/)
      const updater = openStore(fixture.directory)
      try {
        updater.resetPassword(await hashPassword('updated password for tests'))
      } finally {
        updater.close()
      }
      await Promise.race([
        sse.closed,
        delay(5000).then(() => {
          throw new Error('Session revocation left the stream open.')
        }),
      ])
      expect((await fixture.send(api + targetPath(first) + '/status')).status).toBe(401)
      expect(readFileSync(join(repos[0].path, 'app.txt'), 'utf8')).toBe('working copy edit')
    } finally {
      sse.stop()
    }
  } finally {
    for (const controller of stopping) controller.abort()
    await Promise.allSettled(running)
    await fixture.close()
    for (const repo of repos) repo.dispose()
  }
}, 60_000)
