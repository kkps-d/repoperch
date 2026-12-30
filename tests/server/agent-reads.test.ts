import { expect, test, vi } from 'vitest'
import * as status from '../../packages/server/changes/status.ts'
import { createSnapshots } from '../../packages/server/service/snapshots.ts'
import { gitReader, discover } from '../../packages/server/git/index.ts'
import { createGitService } from '@repoperch/server'
import { checkoutSchema, envelopeSchema, pageSchema, type ReadResource } from '@repoperch/contracts'
import { partiallyStaged } from '../fixtures/repository.ts'
import { reads } from '@repoperch/contracts/reads'
import { readResourceSchema } from '@repoperch/contracts'

test('history, comparison, file and host reads agree across both transports', async () => {
  const repo = partiallyStaged()
  const from = repo.git('rev-parse', 'HEAD')
  repo.git('commit', '-m', 'second commit')
  const head = repo.git('rev-parse', 'HEAD')
  const service = await createGitService({ repositories: [repo.path] })
  try {
    const { target } = (await service.inspect(repo.path)).checkout
    const base = '/api/v1/hosts/local/repositories/' + target.repo + '/worktrees/' + target.worktree
    async function compare(resource: ReadResource, query = '', oid?: string) {
      const response = await service.server.inject({
        url: base + reads[resource].path.replace(':oid', oid ?? '') + query,
        headers: { host: '127.0.0.1', 'x-repoperch': '1' },
      })
      const agent = await service.read(
        { target, resource, query, oid },
        new AbortController().signal,
      )
      expect(response.statusCode, resource).toBe(200)
      expect(agent.status, resource).toBe(200)
      const body = response.json()
      expect(agent.body, resource).toEqual({ ...body, observedAt: expect.any(String) })
      return body
    }
    const { generation } = await compare('history')
    const pinned = '?generation=' + generation
    await compare('commit', pinned, head)
    await compare('commitChanges', pinned, head)
    await compare('avatars', pinned + '&oids=' + head)
    await compare('search', pinned + '&mode=message&scope=repository&query=second+commit')
    await compare('statistics')
    await compare('compare', pinned + '&mode=direct&from=' + from + '&to=' + head)
    await compare('compare-working', pinned + '&from=' + head)
    const revision = pinned + '&oid=' + head
    const tree = await compare('tree', revision)
    const file = revision + '&pathId=' + tree.data.items[0].pathId
    for (const resource of ['blob', 'file-history', 'blame'] as const) await compare(resource, file)
    await compare('clones')
    await compare('navigator')
  } finally {
    await service.server.close()
    repo.dispose()
  }
}, 60000)

test('agent and standalone reads share checkout validation, history and invalidation on forget', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  const headers = { host: '127.0.0.1', 'x-repoperch': '1' }
  const inventory = '/api/v1/hosts/local/repositories'
  try {
    const result = await service.server.inject({ url: inventory, headers })
    const [{ target }] = envelopeSchema(pageSchema(checkoutSchema)).parse(result.json()).data.items
    const base = inventory + '/' + target.repo + '/worktrees/' + target.worktree
    const signal = new AbortController().signal
    const read = (resource: ReadResource, query = '', oid?: string) =>
      service.read({ target, resource, query, oid }, signal)
    const oid = repo.git('rev-parse', 'HEAD')
    for (const [resource, leaf] of [
      ['status', 'status'],
      ['history', 'history'],
      ['commit', 'commits/' + oid],
      ['commitChanges', 'commits/' + oid + '/changes'],
    ] as const) {
      const direct = await service.server.inject({ url: base + '/' + leaf, headers })
      expect(direct.statusCode).toBe(200)
      const agent = await read(resource, '', leaf.startsWith('commits/') ? oid : undefined)
      expect(agent.status).toBe(200)
      expect(agent.body).toEqual({ ...direct.json(), observedAt: expect.any(String) })
    }
    expect((await read('history', '?limit=0')).status).toBe(400)
    service.forget(target)
    expect((await read('status')).status).toBe(404)
    expect((await read('commit', '', oid)).status).toBe(404)
  } finally {
    await service.server.close()
    repo.dispose()
  }
}, 30000)

test('all agent reads reject invalid queries and cancellation without HTTP injection', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  const inject = vi.spyOn(service.server, 'inject')
  try {
    const { target } = (await service.inspect(repo.path)).checkout
    const oid = repo.git('rev-parse', 'HEAD')
    for (const resource of readResourceSchema.options) {
      const input = { target, resource, oid, query: '' }
      expect(await service.read(input, AbortSignal.abort()), resource).toMatchObject({
        status: 409,
        body: { error: { code: 'BUSY', retryable: true } },
      })
      const invalid = await service.read(
        { ...input, query: '?unexpected=1' },
        new AbortController().signal,
      )
      expect(invalid, resource).toMatchObject({
        status: 400,
        body: { error: { code: 'INVALID_QUERY' } },
      })
    }
    expect(inject).not.toHaveBeenCalled()
  } finally {
    inject.mockRestore()
    await service.server.close()
    repo.dispose()
  }
})

test('working reads agree on filtering, patches, stale handles and malformed queries', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  try {
    const { target } = (await service.inspect(repo.path)).checkout
    const base = '/api/v1/hosts/local/repositories/' + target.repo + '/worktrees/' + target.worktree
    async function compare(resource: 'status' | 'changes' | 'diff', query = '', expected = 200) {
      const direct = await service.server.inject({
        url: base + '/' + resource + query,
        headers: { host: '127.0.0.1', 'x-repoperch': '1' },
      })
      const inject = vi.spyOn(service.server, 'inject')
      const agent = await service.read({ target, resource, query }, new AbortController().signal)
      expect(inject).not.toHaveBeenCalled()
      inject.mockRestore()
      expect(direct.statusCode).toBe(expected)
      expect(agent.status).toBe(expected)
      const body = direct.json()
      if (expected === 200) expect(agent.body).toEqual({ ...body, observedAt: expect.any(String) })
      else expect(agent.body).toEqual({ error: { ...body.error, requestId: expect.any(String) } })
      return body
    }
    const snapshot = (await compare('status')).data.snapshot
    const query = '?side=unstaged&snapshot=' + snapshot
    const files = (await compare('changes', query + '&filter=with+spaces')).data.items
    expect(files).toHaveLength(1)
    const patch = '?comparisonId=' + files[0].comparisonId
    await compare('diff', patch)
    await compare('changes', query + '&side=staged', 400)
    await compare('diff', patch + '&context=101', 400)
    await compare('status', '?unexpected=1', 400)
    repo.write('file with spaces.txt', 'new working version\n')
    await compare('status')
    await compare('changes', query, 409)
    await compare('diff', patch, 409)
  } finally {
    await service.server.close()
    repo.dispose()
  }
}, 30000)

test('a cancelled agent status never starts a snapshot scan', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  const scan = vi.spyOn(status, 'scan')
  try {
    const { target } = (await service.inspect(repo.path)).checkout
    const result = await service.read(
      { target, resource: 'status', query: '' },
      AbortSignal.abort(),
    )
    expect(result).toMatchObject({
      status: 409,
      body: { error: { code: 'BUSY', retryable: true } },
    })
    expect(scan).not.toHaveBeenCalled()
  } finally {
    scan.mockRestore()
    await service.server.close()
    repo.dispose()
  }
}, 15000)

test('cancelling the only agent status consumer aborts the running scan', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  const controller = new AbortController()
  const realScan = status.scan
  const scan = vi.spyOn(status, 'scan').mockImplementation((...args) => {
    const pending = realScan(...args)
    queueMicrotask(() => controller.abort())
    return pending
  })
  try {
    const { target } = (await service.inspect(repo.path)).checkout
    const result = await service.read({ target, resource: 'status', query: '' }, controller.signal)
    expect(result).toMatchObject({ status: 409, body: { error: { code: 'BUSY' } } })
    expect(scan.mock.calls[0][2]?.aborted).toBe(true)
  } finally {
    await Promise.allSettled(scan.mock.results.map((result) => result.value))
    scan.mockRestore()
    await service.server.close()
    repo.dispose()
  }
}, 15000)

test('cancelling one consumer leaves a shared snapshot scan running for the other', async () => {
  const fixture = partiallyStaged()
  const scan = vi.spyOn(status, 'scan')
  try {
    const git = await gitReader()
    const repo = await discover(git, fixture.path, {})
    const snapshots = createSnapshots(git, {
      registered: () => repo,
      authorized: async () => repo,
    })
    const first = new AbortController()
    const second = new AbortController()
    const pending = snapshots.current(repo, first.signal)
    const survivor = snapshots.current(repo, second.signal)
    // Both authorizations resolve before this continuation. Git has not returned yet.
    await Promise.resolve()
    expect(scan).toHaveBeenCalledTimes(1)
    const shared = scan.mock.calls[0][2]!
    first.abort()
    await expect(pending).rejects.toBe(first.signal.reason)
    expect(shared.aborted).toBe(false)
    const snapshot = await survivor
    expect(snapshot.status.counts.distinct).toBe(2)
    expect(snapshots.previous(repo.checkout.target.worktree)).toBe(snapshot)
    expect(scan).toHaveBeenCalledTimes(1)
  } finally {
    scan.mockRestore()
    fixture.dispose()
  }
}, 15000)
