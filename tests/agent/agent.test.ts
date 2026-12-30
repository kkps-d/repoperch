import { randomUUID } from 'node:crypto'
import {
  accessSync,
  constants,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test, vi } from 'vitest'
import { directorySchema, inspectionSchema, locationsSchema, envelopeSchema, navigatorSchema } from '@repoperch/contracts'
import type {
  AgentRequest,
  Checkout,
  Directory,
  DirectoryLocation,
} from '@repoperch/contracts'
import { createAgentService } from '../../packages/agent/service'
import { ReadError, samePath } from '@repoperch/discovery'
import { partiallyStaged } from '../fixtures/repository'

function dispatcher(service: Awaited<ReturnType<typeof createAgentService>>, signal: AbortSignal) {
  return (
    input: AgentRequest['input'],
    operation: AgentRequest['operation'],
    scope = 'owner',
  ) =>
    service.dispatch(
      { type: 'request', id: randomUUID(), scope, operation, input } as AgentRequest,
      signal,
    )
}

test('scopes discovery, persists linked worktrees and forwards real Git events', async () => {
  const fixture = partiallyStaged()
  const root = realpathSync(fixture.root)
  vi.stubEnv(process.platform === 'win32' ? 'USERPROFILE' : 'HOME', root)
  mkdirSync(join(root, 'Downloads'))
  mkdirSync(join(root, 'Desktop'))
  mkdirSync(join(root, 'Documents'))
  fixture.git('remote', 'add', 'origin', 'https://secret@example.invalid/repo.git')
  const state = join(root, 'state')
  mkdirSync(state, { mode: 0o700 })
  const linked = join(root, 'linked')
  fixture.git('worktree', 'add', '-b', 'agent', linked)
  const index = join(fixture.path, '.git', 'index')
  const file = join(fixture.path, 'file with spaces.txt')
  for (const path of [fixture.path, index, file]) accessSync(path, constants.W_OK)
  const before = {
    index: readFileSync(index),
    modified: statSync(index).mtimeMs,
    refs: fixture.git('show-ref'),
    file: readFileSync(file),
  }
  const hostId = randomUUID()
  const checked: string[][] = []
  let blocked = false
  const volumes = {
    roots: async () => [root],
    allows: async (path: string) => !relative(root, path).startsWith('..'),
    scope: async (paths: readonly string[]) => {
      checked.push([...paths])
      if (blocked) throw new ReadError(403, 'FORBIDDEN', 'Read permission was revoked.')
    },
  }
  let service = await createAgentService(state, hostId, volumes)
  const signal = new AbortController()
  const request = dispatcher(service, signal.signal)
  try {
    const roots = (await request({}, 'roots')).body as {
      items: DirectoryLocation[]
    }
    expect(roots.items).toHaveLength(4)
    expect(roots.items[0].displayPath).toBe(root)
    expect(roots.items.slice(1).map((item) => item.name)).toEqual([
      'Desktop',
      'Downloads',
      'Documents',
    ])
    await expect(
      request({ handle: roots.items[0].handle }, 'browse', 'another-session'),
    ).rejects.toMatchObject({ code: 'CURSOR_EXPIRED' })
    const directory = (await request({ handle: roots.items[0].handle }, 'browse')).body as Directory
    expect(directory.parent).toBeNull()
    const main = directory.items.find((item) => item.name === 'demo')
    expect(main).toMatchObject({
      candidate: true,
      kind: 'directory',
      modifiedAt: statSync(fixture.path, { bigint: true }).mtime.toISOString(),
    })
    const listing = directorySchema.parse((await request({ handle: main!.handle! }, 'browse')).body)
    const selected = listing.items.find((item) => item.name === 'file with spaces.txt')!
    expect(selected).toMatchObject({
      kind: 'file',
      handle: expect.any(String),
      modifiedAt: statSync(file, { bigint: true }).mtime.toISOString(),
      size: before.file.length,
    })
    for (const operation of ['browse', 'inspect', 'add'] as const) {
      await expect(request({ handle: selected.handle! }, operation)).rejects.toMatchObject({
        code: 'CURSOR_EXPIRED',
      })
    }
    const inspection = inspectionSchema.parse(
      (await request({ handle: main!.handle! }, 'inspect')).body,
    )
    expect(inspection).toMatchObject({ branch: 'main', remote: 'origin' })
    expect(JSON.stringify(inspection)).not.toContain('secret')
    expect(inspection.linked.some((item) => samePath(item.displayPath, linked))).toBe(true)
    const [checkout, duplicate, other] = (
      await Promise.all([
        request({ handle: main!.handle! }, 'add'),
        request({ handle: main!.handle! }, 'add'),
        request({ handle: inspection.linked[0].handle }, 'add'),
      ])
    ).map((response) => response.body as Checkout)
    expect(duplicate).toEqual(checkout)
    expect(other.target.host).toBe(hostId)
    expect(other.target.repo).toBe(checkout.target.repo)
    expect(other.target.worktree).not.toBe(checkout.target.worktree)
    const nav = await request({target: checkout.target, resource:'navigator',query:''},'read')
    const tree = envelopeSchema(navigatorSchema).parse(nav.body).data
    expect(tree.remotes).toEqual(['origin'])
    expect(JSON.stringify(tree)).not.toContain('secret')
    const sibling = tree.worktrees.find(item => item.branch === 'agent')!
    expect(sibling.handle).toBeTruthy()
    await expect(request({handle:sibling.handle!},'add','another-session')).rejects.toMatchObject({code:'CURSOR_EXPIRED'})
    expect((await request({handle:sibling.handle!},'add')).body).toEqual(other)
    const status = await request({ target: checkout.target, resource: 'status', query: '' }, 'read')
    expect(status).toMatchObject({
      status: 200,
      body: {
        target: checkout.target,
        data: { counts: { staged: 1, unstaged: 2 } },
      },
    })
    expect(
      checked.some((paths) => paths.includes(join(checkout.displayPath, '.git', 'objects'))),
    ).toBe(true)
    const frames: string[] = []
    let ended = false
    const stop = await service.subscribe(
      checkout.target,
      {
        send: (frame) => {
          if (frame.event === 'invalidation') frames.push(...frame.data.areas)
        },
        end: () => {
          ended = true
        },
      },
      undefined,
      signal.signal,
    )
    expect(frames).toContain('resync')
    fixture.write('new.txt', 'agent edit')
    await expect.poll(() => frames.includes('paths'), { timeout: 5000 }).toBe(true)
    blocked = true
    expect(
      await request({ target: checkout.target, resource: 'status', query: '' }, 'read'),
    ).toMatchObject({ status: 403 })
    blocked = false
    await request({ target: checkout.target }, 'forget')
    expect(ended).toBe(true)
    stop()
    expect(readFileSync(file)).toEqual(before.file)
    expect(readFileSync(index)).toEqual(before.index)
    expect(statSync(index).mtimeMs).toBe(before.modified)
    expect(fixture.git('show-ref')).toBe(before.refs)
    await service.close()
    service = await createAgentService(state, hostId, volumes)
    expect(service.inventory()).toEqual([other])
    const restarted = dispatcher(service, signal.signal)
    expect(
      await restarted(
        {
          target: { ...other.target, host: randomUUID() },
          resource: 'status',
          query: '',
        },
        'read',
      ),
    ).toMatchObject({ status: 404 })

    const fresh = ((await restarted({}, 'roots')).body as { items: DirectoryLocation[] }).items[0]
    const read = (await restarted({ handle: fresh.handle }, 'browse')).body as Directory
    const original = read.items.find((item) => item.name === 'demo')!
    renameSync(fixture.path, join(root, 'old'))
    mkdirSync(fixture.path)
    await expect(restarted({ handle: original.handle! }, 'inspect')).rejects.toMatchObject({
      code: 'TARGET_MISSING',
    })
  } finally {
    vi.unstubAllEnvs()
    signal.abort()
    await service.close()
    fixture.dispose()
  }
}, 30_000)

test('pages file selections without losing the folder handle or crossing hidden-file filters', async () => {
  const fixture = partiallyStaged()
  const root = realpathSync(fixture.root)
  const state = join(root, 'state')
  mkdirSync(state, { mode: 0o700 })
  const parent = join(root, 'projects')
  mkdirSync(parent)
  renameSync(fixture.path, join(parent, 'demo'))
  for (let i = 0; i < 126; i++) writeFileSync(join(parent, `file-${i}`), '')
  writeFileSync(join(parent, '.hidden'), '')
  const service = await createAgentService(state, randomUUID(), {
    roots: async () => [root],
    allows: async (path) => !relative(root, path).startsWith('..'),
    scope: async () => {},
  })
  const request = dispatcher(service, new AbortController().signal)
  const roots = async () => locationsSchema.parse((await request({}, 'roots')).body).items
  const browse = async (handle: string, cursor?: string) =>
    directorySchema.parse((await request({ handle, cursor }, 'browse')).body)
  try {
    const listing = await browse((await roots())[0].handle)
    const handle = listing.items.find((entry) => entry.name === 'projects')!.handle!
    const first = await browse(handle)
    expect(first.items).toHaveLength(125)
    const cursor = first.nextCursor!
    await expect(request({ handle, cursor, hidden: true }, 'browse')).rejects.toMatchObject({
      code: 'CURSOR_EXPIRED',
    })
    const second = await browse(handle, cursor)
    expect(second.nextCursor).toBeNull()
    const items = [...first.items, ...second.items]
    expect(new Set(items.map((item) => item.handle)).size).toBe(127)
    expect(items.filter((item) => item.size === 0)).toHaveLength(126)
    await request({ handle: items.find((entry) => entry.name === 'demo')!.handle! }, 'add')
    expect((await roots()).some((item) => samePath(item.displayPath, parent))).toBe(true)
  } finally {
    await service.close()
    fixture.dispose()
  }
}, 30_000)
