import { expect, test } from 'vitest'
import { createGitService } from '@forkette/server'
import { checkoutSchema, envelopeSchema, pageSchema, type ReadResource } from '@forkette/contracts'
import { partiallyStaged } from '../fixtures/repository.ts'

test('agent and standalone reads share checkout validation, history and invalidation on forget', async () => {
  const repo = partiallyStaged()
  const service = await createGitService({ repositories: [repo.path] })
  const headers = { host: '127.0.0.1', 'x-forkette': '1' }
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
