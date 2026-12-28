import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { oidSchema, sideSchema, targetSchema, type Host, type Target } from '@forkette/contracts'
import {
  discover,
  gitReader,
  hash,
  missing,
  ReadError,
  stale,
  unavailable,
  type Repository,
} from './git.ts'
import { scan, type Snapshot } from './status.ts'
import { preview } from './diff.ts'
import { historyReader } from './history.ts'
import { createRepositoryEvents } from './events.ts'

type Options = { repositories: string[]; gitPath?: string; origins?: string[] }
const prefix = '/api/v1'
const targetPath = prefix + '/hosts/:host/repositories/:repo/worktrees/:worktree'
const empty = z.strictObject({})
const id = z.string().regex(/^[a-f0-9]{64}$/)
const integer = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(min).max(max))
const paging = {
  cursor: id.optional(),
  limit: integer(1, 250).default(100),
}
const changesQuery = z.strictObject({
  ...paging,
  side: sideSchema,
  snapshot: id,
  filter: z.string().max(256).optional(),
})
const diffQuery = z.strictObject({
  comparisonId: id,
  context: integer(0, 100).default(3),
  whitespace: z.enum(['exact', 'ignore']).default('exact'),
  size: z.enum(['normal', 'expanded']).default('normal'),
})
const historyQuery = z.strictObject(paging)
const commitParams = targetSchema.extend({ oid: oidSchema })
const commitQuery = z.strictObject({ generation: id.optional() })
const commitChangesQuery = z.strictObject({
  ...paging,
  ...commitQuery.shape,
  parent: integer(1, 65535).optional(),
})
const invalid = () => new ReadError(400, 'INVALID_QUERY', 'Invalid request parameters.')
const forbidden = () => new ReadError(403, 'FORBIDDEN', 'This request is not authorized.')
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i
function envelope<T>(data: T, target?: Target, generation?: string) {
  return { data, observedAt: new Date().toISOString(), target, generation }
}

export async function createServer(options: Options) {
  const server = Fastify({
    exposeHeadRoutes: false,
    logger: false,
    requestIdHeader: false,
  })
  const git = await gitReader(options.gitPath)
  const history = historyReader(git)
  const events = createRepositoryEvents()
  server.addHook('preClose', async () => events.close())
  const repositories = new Map<string, Repository>()
  for (const registered of options.repositories) {
    const repository = await discover(git, registered)
    repositories.set(repository.checkout.target.worktree, repository)
  }
  const cursors = new Map<
    string,
    {
      key: string
      offset: number
      history?: { target: string; generation: string }
    }
  >()
  const nonce = randomUUID()
  function page<T>(
    items: T[],
    query: { limit: number; cursor?: string },
    key: string,
    history?: { target: string; generation: string },
  ) {
    key = hash(key, String(query.limit))
    const cursor = query.cursor && cursors.get(query.cursor)
    if (query.cursor && (!cursor || cursor.key !== key)) {
      throw new ReadError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
    }
    const offset = cursor ? cursor.offset : 0
    const next = offset + query.limit
    const nextCursor = next < items.length ? hash(nonce, key, String(next)) : null
    if (nextCursor) {
      if (cursors.size >= 1024) cursors.delete(cursors.keys().next().value!)
      cursors.set(nextCursor, { key, offset: next, history })
    }
    return { items: items.slice(offset, next), nextCursor }
  }

  const previous = new Map<string, Snapshot>()
  const scans = new Map<string, Promise<Snapshot>>()
  const expired = new Map<string, string>()
  async function current(repo: Repository) {
    const key = repo.checkout.target.worktree
    const pending = scans.get(key)
    if (pending) return pending
    const task = authorized(repo)
      .then((checked) => scan(git, checked))
      .then((snapshot) => {
        const prior = previous.get(key)
        if (prior && prior.status.snapshot !== snapshot.status.snapshot) {
          for (const handle of prior.pairs.keys()) expired.set(handle, key)
          while (expired.size > 50000) expired.delete(expired.keys().next().value!)
        }
        previous.set(key, snapshot)
        return snapshot
      })
      .finally(() => scans.delete(key))
    scans.set(key, task)
    return task
  }

  function registered(request: FastifyRequest) {
    const target = targetSchema.parse(request.params)
    const repo = repositories.get(target.worktree)
    if (!repo || target.host !== 'local' || target.repo !== repo.checkout.target.repo)
      throw missing()
    return repo
  }
  async function authorized(repo: Repository) {
    const fresh = await discover(git, repo.root)
    if (
      fresh.root !== repo.root ||
      fresh.gitDir !== repo.gitDir ||
      fresh.common !== repo.common ||
      fresh.checkout.bare !== repo.checkout.bare
    )
      throw missing()
    return repo
  }
  async function whileConnected<T>(reply: FastifyReply, read: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    reply.raw.once('close', cancel)
    if (reply.raw.destroyed) cancel()
    try {
      return await read(controller.signal)
    } finally {
      reply.raw.off('close', cancel)
    }
  }
  server.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/') && !request.routeOptions.url?.startsWith(prefix + '/'))
      return
    reply.header('Cache-Control', 'private, no-store')
    if (request.method !== 'GET')
      throw new ReadError(405, 'READ_ONLY', 'Only GET requests are supported.')
    const { host, origin } = request.headers
    if (
      !host ||
      !loopback.test(host) ||
      request.headers['x-forkette'] !== '1' ||
      request.headers['sec-fetch-site'] === 'cross-site' ||
      (origin &&
        origin !== 'http://' + host &&
        origin !== 'https://' + host &&
        !options.origins?.includes(origin))
    ) {
      throw forbidden()
    }
  })
  server.setErrorHandler((error, request, reply) => {
    const issue =
      error instanceof ReadError
        ? error
        : error instanceof z.ZodError
          ? invalid()
          : (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? missing()
            : unavailable()
    return reply.code(issue.status).send({
      error: {
        code: issue.code,
        message: issue.message,
        retryable: issue.retryable,
        requestId: request.id,
      },
    })
  })
  server.setNotFoundHandler(async () => {
    throw missing()
  })
  server.get(prefix + '/hosts', async (request) => {
    empty.parse(request.query)
    const host: Host = {
      id: 'local',
      name: 'Local',
      online: true,
      lastContact: new Date().toISOString(),
      capabilities: ['status', 'changes', 'diff', 'history', 'events'],
    }
    return envelope([host])
  })
  server.get(prefix + '/hosts/:host/repositories', async (request) => {
    if ((request.params as { host: string }).host !== 'local') throw missing()
    const query = z.strictObject(paging).parse(request.query)
    return envelope(
      page(
        [...repositories.values()].map((repo) => repo.checkout),
        query,
        'local',
      ),
    )
  })
  server.get(targetPath + '/status', async (request) => {
    empty.parse(request.query)
    const repo = registered(request)
    const { status } = await current(repo)
    return envelope(status, repo.checkout.target, status.snapshot)
  })
  server.get(targetPath + '/changes', async (request) => {
    const query = changesQuery.parse(request.query)
    // A changes cursor enumerates a frozen status result, even while an agent
    // edits files. Only status and diff need to touch the checkout again.
    const repo = registered(request)
    const snapshot = previous.get(repo.checkout.target.worktree)
    if (!snapshot || query.snapshot !== snapshot.status.snapshot) throw stale()
    const filter = (query.filter ?? '').toLowerCase()
    const items = !filter
      ? snapshot.changes[query.side]
      : snapshot.changes[query.side].filter(
          (change) =>
            change.displayPath.toLowerCase().includes(filter) ||
            change.previousPath?.toLowerCase().includes(filter),
        )
    return envelope(
      page(items, query, hash(query.snapshot, query.side, filter)),
      repo.checkout.target,
      query.snapshot,
    )
  })
  server.get(targetPath + '/history', async (request, reply) => {
    const query = historyQuery.parse(request.query)
    const repo = await authorized(registered(request))
    const { data, generation } = await whileConnected(reply, (signal) =>
      history.page(repo, query, signal),
    )
    return envelope(data, repo.checkout.target, generation)
  })
  server.get(targetPath + '/commits/:oid', async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const { generation } = commitQuery.parse(request.query)
    const repo = await authorized(registered(request))
    const { data, traversal } = await whileConnected(reply, (signal) =>
      history.detail(repo, oid, generation, signal),
    )
    return envelope(data, repo.checkout.target, traversal.generation)
  })
  server.get(targetPath + '/commits/:oid/changes', async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const query = commitChangesQuery.parse(request.query)
    const repo = await authorized(registered(request))
    const target = repo.checkout.target.worktree
    const prior = query.cursor ? cursors.get(query.cursor)?.history : undefined
    if (
      query.cursor &&
      (!prior ||
        prior.target !== target ||
        (query.generation && prior.generation !== query.generation))
    ) {
      throw new ReadError(410, 'CURSOR_EXPIRED', 'Refresh the list to continue.')
    }
    const generation = prior?.generation ?? query.generation
    const result = await whileConnected(reply, (signal) =>
      history.changes(repo, oid, generation, query.parent, signal),
    )
    const data = page(result.items, query, result.key, {
      target,
      generation: result.traversal.generation,
    })
    history.issue(result.traversal, data.items, result.pairs)
    return envelope(data, repo.checkout.target, result.traversal.generation)
  })
  server.get(targetPath + '/events', async (request, reply) => {
    empty.parse(request.query)
    const repo = await authorized(registered(request))
    events.subscribe(repo, request, reply, () => authorized(repo))
  })
  server.get(targetPath + '/diff', async (request, reply) => {
    const query = diffQuery.parse(request.query)
    const repo = registered(request)
    const target = repo.checkout.target
    const historical = history.comparison(repo, query.comparisonId)
    if (historical) {
      await authorized(repo)
      const data = await whileConnected(reply, (signal) =>
        preview(git, repo, historical.pair, query, signal),
      )
      return envelope(data, target, historical.generation)
    }
    if (!previous.get(target.worktree)?.pairs.has(query.comparisonId)) {
      if (expired.get(query.comparisonId) === target.worktree) throw stale()
      throw invalid()
    }
    const snapshot = await current(repo)
    const pair = snapshot.pairs.get(query.comparisonId)
    if (!pair) throw stale()
    return whileConnected(reply, async (signal) => {
      const data = await preview(git, repo, pair, query, signal)
      const verified = await current(repo)
      if (verified.status.snapshot !== snapshot.status.snapshot) throw stale()
      return envelope(data, repo.checkout.target, snapshot.status.snapshot)
    })
  })
  return server
}
