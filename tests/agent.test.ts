import { randomUUID } from 'node:crypto'
import {
  accessSync,
  constants,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test } from 'vitest'
import type {
  AgentRequest,
  Checkout,
  Directory,
  DirectoryLocation,
  Inspection,
} from '@forkette/contracts'
import { createAgentService } from '../packages/agent/discovery'
import { ReadError, samePath } from '../packages/server/git'
import { partiallyStaged } from './repository'

test('scopes discovery, persists linked worktrees and forwards real Git events', async () => {
  const fixture = partiallyStaged()
  const root = realpathSync(fixture.root)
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
  const request = (
    input: AgentRequest['input'],
    operation: AgentRequest['operation'],
    scope = 'owner',
  ) =>
    service.dispatch(
      {
        type: 'request',
        id: randomUUID(),
        scope,
        operation,
        input,
      } as AgentRequest,
      signal.signal,
    )
  try {
    const roots = (await request({}, 'roots')).body as {
      items: DirectoryLocation[]
    }
    expect(roots.items).toHaveLength(1)
    await expect(
      request({ handle: roots.items[0].handle }, 'browse', 'another-session'),
    ).rejects.toMatchObject({ code: 'CURSOR_EXPIRED' })
    const directory = (await request({ handle: roots.items[0].handle }, 'browse')).body as Directory
    expect(directory.parent).toBeNull()
    const main = directory.items.find((item) => item.name === 'demo')
    expect(main).toMatchObject({ candidate: true, kind: 'directory' })
    const inspection = (await request({ handle: main!.handle! }, 'inspect')).body as Inspection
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
    expect(
      await request(
        {
          target: { ...other.target, host: randomUUID() },
          resource: 'status',
          query: '',
        },
        'read',
      ),
    ).toMatchObject({ status: 404 })

    const fresh = ((await request({}, 'roots')).body as { items: DirectoryLocation[] }).items[0]
    const read = (await request({ handle: fresh.handle }, 'browse')).body as Directory
    const original = read.items.find((item) => item.name === 'demo')!
    renameSync(fixture.path, join(root, 'old'))
    mkdirSync(fixture.path)
    await expect(request({ handle: original.handle! }, 'inspect')).rejects.toMatchObject({
      code: 'TARGET_MISSING',
    })
  } finally {
    signal.abort()
    await service.close()
    fixture.dispose()
  }
}, 30_000)
