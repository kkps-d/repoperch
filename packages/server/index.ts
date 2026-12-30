import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { z } from 'zod'
import {
  browseInputSchema,
  avatarQuerySchema,
  compareQuerySchema,
  compareWorkingQuerySchema,
  eventId,
  forgetInputSchema,
  inspectInputSchema,
  oidSchema,
  searchQuerySchema,
  sideSchema,
  statisticsQuerySchema,
  targetSchema,
  type Host,
  type Target,
  type ReadResource,
} from '@forkette/contracts'
import { createDiscovery } from '../agent/discovery.ts'
import { localLocations } from '../agent/locations.ts'
import { statePath } from '../agent/state.ts'
import {
  discover,
  gitReader,
  hash,
  missing,
  ReadError,
  stale,
  unavailable,
  type ReadGuard,
  type Repository,
} from './git.ts'
import { scan, type Snapshot } from './status.ts'
import { preview } from './diff.ts'
import { compareWorking } from './working-comparison.ts'
import { historyReader, readRefs, symbolicHead } from './history.ts'
import { fileReader } from './files.ts'
import { navigatorData, type LinkResolver } from './navigator.ts'
import { observeClone } from './clones.ts'
import { createRepositoryEvents } from './events.ts'
import { repositoryStatistics } from './statistics.ts'

type Options = {
  repositories: string[]
  gitPath?: string
  origins?: string[]
  hostId?: string
  scope?: ReadGuard
  exactSafeDirectory?: boolean
}
type LocalOptions = {
  localDataDirectory?: string
  addStartupRepositories?: boolean
  onSkippedStartupRepository?: (path: string, error: unknown) => void
}
const prefix = '/api/v1'
const localHostPath = prefix + '/hosts/local'
const discoveryPosts = new Set(
  ['browse', 'inspect', 'register', 'forget'].map((name) => localHostPath + '/' + name),
)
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
const historyQuery = z
  .strictObject({ ...paging, stash: oidSchema.optional() })
  .refine((q) => !(q.cursor && q.stash))
const commitParams = targetSchema.extend({ oid: oidSchema })
const commitQuery = z.strictObject({ generation: id.optional() })
const commitChangesQuery = z.strictObject({
  ...paging,
  ...commitQuery.shape,
  parent: integer(1, 65535).optional(),
})
const revisionFile = { generation: id, oid: oidSchema, pathId: id }
const treeQuery = z.strictObject({
  ...revisionFile,
  ...paging,
  pathId: id.optional(),
})
const blobQuery = z.strictObject(revisionFile)
const fileHistoryQuery = z.strictObject({ ...revisionFile, ...paging })
const blameQuery = z.strictObject({ ...revisionFile, ...paging })
const invalid = () => new ReadError(400, 'INVALID_QUERY', 'Invalid request parameters.')
const forbidden = () => new ReadError(403, 'FORBIDDEN', 'This request is not authorized.')
const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i
function envelope<T>(data: T, target?: Target, generation?: string) {
  return { data, observedAt: new Date().toISOString(), target, generation }
}

async function connected<T>(
  reply: FastifyReply,
  read: (signal: AbortSignal) => Promise<T>,
  injected?: AbortSignal,
) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  reply.raw.once('close', cancel)
  if (reply.raw.destroyed) cancel()
  try {
    const signal = injected ? AbortSignal.any([controller.signal, injected]) : controller.signal
    return await read(signal)
  } finally {
    reply.raw.off('close', cancel)
  }
}

export async function createGitService(options: Options & LocalOptions) {
  const hostId = options.hostId ?? 'local'
  const requestSignal = new AsyncLocalStorage<AbortSignal>()
  let link: LinkResolver = async () => null
  const server = Fastify({
    exposeHeadRoutes: false,
    logger: false,
    requestIdHeader: false,
  })
  const git = await gitReader(options.gitPath, options.exactSafeDirectory)
  const history = historyReader(git)
  const files = fileReader(git, history)
  const events = createRepositoryEvents()
  server.addHook('preClose', async () => events.close())
  const repositories = new Map<string, Repository>()
  const inspect = (path: string, signal?: AbortSignal) =>
    discover(git, path, {
      hostId,
      scope: options.scope,
      signal,
    })
  for (const registered of options.repositories) {
    const repository = await inspect(registered)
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
  const scans = new Map<
    string,
    {
      controller: AbortController
      task: Promise<Snapshot>
      consumers: number
    }
  >()
  const expired = new Map<string, string>()
  async function current(repo: Repository, signal = requestSignal.getStore()) {
    const key = repo.checkout.target.worktree
    const checked = await authorized(repo, signal)
    signal?.throwIfAborted()
    let pending = scans.get(key)
    if (!pending || pending.controller.signal.aborted) {
      const controller = new AbortController()
      const task = scan(git, checked, controller.signal)
        .then((snapshot) => {
          if (controller.signal.aborted || registered(repo.checkout.target) !== repo)
            throw missing()
          const prior = previous.get(key)
          if (prior && prior.status.snapshot !== snapshot.status.snapshot) {
            for (const handle of prior.pairs.keys()) expired.set(handle, key)
            while (expired.size > 50000) expired.delete(expired.keys().next().value!)
          }
          previous.set(key, snapshot)
          return snapshot
        })
        .finally(() => {
          if (scans.get(key)?.controller === controller) scans.delete(key)
        })
      pending = { controller, task, consumers: 0 }
      scans.set(key, pending)
    }
    const used = pending
    used.consumers++
    let cancel: () => void = () => {}
    try {
      return await new Promise<Snapshot>((resolve, reject) => {
        cancel = () => reject(signal?.reason)
        signal?.addEventListener('abort', cancel, { once: true })
        void used.task.then(resolve, reject)
      })
    } finally {
      signal?.removeEventListener('abort', cancel)
      if (--used.consumers === 0 && signal?.aborted) used.controller.abort()
    }
  }

  function registered(target: Target) {
    const repo = repositories.get(target.worktree)
    if (!repo || target.host !== hostId || target.repo !== repo.checkout.target.repo)
      throw missing()
    return repo
  }
  const registeredRequest = (request: FastifyRequest) =>
    registered(targetSchema.parse(request.params))
  async function authorized(repo: Repository, signal = requestSignal.getStore()) {
    if (registered(repo.checkout.target) !== repo) throw missing()
    const fresh = await inspect(repo.root, signal)
    if (
      fresh.root !== repo.root ||
      fresh.gitDir !== repo.gitDir ||
      fresh.common !== repo.common ||
      fresh.checkout.bare !== repo.checkout.bare ||
      fresh.identity !== repo.identity
    )
      throw missing()
    if (registered(repo.checkout.target) !== repo) throw missing()
    return repo
  }
  const whileConnected = <T>(reply: FastifyReply, read: (signal: AbortSignal) => Promise<T>) =>
    connected(reply, read, requestSignal.getStore())
  server.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/') && !request.routeOptions.url?.startsWith(prefix + '/'))
      return
    reply.header('Cache-Control', 'private, no-store')
    const route = request.routeOptions.url ?? ''
    const discoveryPost =
      options.localDataDirectory && request.method === 'POST' && discoveryPosts.has(route)
    if (request.method !== 'GET' && !discoveryPost)
      throw new ReadError(405, 'READ_ONLY', 'This endpoint only supports GET requests.')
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
    if (
      discoveryPost &&
      ((origin !== undefined && origin !== 'http://' + host) ||
        (request.headers['sec-fetch-site'] !== undefined &&
          request.headers['sec-fetch-site'] !== 'same-origin') ||
        !/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? ''))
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
      id: hostId,
      name: 'Local',
      online: true,
      lastContact: new Date().toISOString(),
      capabilities: [
        'status',
        'changes',
        'diff',
        'history',
        'avatars',
        'search',
        'compare',
        'compare-working',
        'files',
        'navigator',
        'events',
        'clones',
        'statistics',
        ...(options.localDataDirectory ? ['discovery'] : []),
      ],
    }
    return envelope([host])
  })
  server.get(prefix + '/hosts/:host/repositories', async (request) => {
    if ((request.params as { host: string }).host !== hostId) throw missing()
    const query = z.strictObject(paging).parse(request.query)
    const items = [...repositories.values()].map((repo) => repo.checkout)
    return envelope(page(items, query, hash(hostId, JSON.stringify(items))))
  })
  server.get(targetPath + '/clones', async (request, reply) => {
    const { branch } = z
      .strictObject({ branch: z.string().max(4096).optional() })
      .parse(request.query)
    const repo = registeredRequest(request)
    const { data, generation } = await whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await observeClone(git, repo, branch, signal)
      await authorized(repo, signal)
      return result
    })
    return envelope(data, repo.checkout.target, generation)
  })
  async function navigator(target: Target, scope: string, signal: AbortSignal) {
    const repo = await authorized(registered(target), signal)
    const refs = await readRefs(git, repo, signal)
    const data = await navigatorData(git, repo, refs, (path) => link(scope, path), signal)
    await authorized(repo, signal)
    return envelope(data, repo.checkout.target, refs.generation)
  }
  server.get(targetPath + '/navigator', async (request, reply) => {
    empty.parse(request.query)
    return whileConnected(reply, (signal) =>
      navigator(targetSchema.parse(request.params), hostId, signal),
    )
  })
  server.get(targetPath + '/status', async (request, reply) => {
    empty.parse(request.query)
    const repo = registeredRequest(request)
    const { status } = await whileConnected(reply, (signal) => current(repo, signal))
    return envelope(status, repo.checkout.target, status.snapshot)
  })
  server.get(targetPath + '/changes', async (request) => {
    const query = changesQuery.parse(request.query)
    // A changes cursor enumerates a frozen status result, even while an agent
    // edits files. Only status and diff need to touch the checkout again.
    const repo = registeredRequest(request)
    if (options.scope) await authorized(repo)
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
    const repo = await authorized(registeredRequest(request))
    const { data, generation } = await whileConnected(reply, (signal) =>
      history.page(repo, query, signal),
    )
    return envelope(data, repo.checkout.target, generation)
  })
  server.get(targetPath + '/search', async (request, reply) => {
    const query = searchQuerySchema
      .extend({ limit: integer(1, 100).default(50) })
      .parse(request.query)
    const repo = registeredRequest(request)
    const data = await whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await history.search(repo, query, signal)
      await authorized(repo, signal)
      return result
    })
    return envelope(data, repo.checkout.target, query.generation)
  })
  server.get(targetPath + '/compare', async (request, reply) => {
    const query = compareQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const result = await history.compare(repo, query, signal)
      await authorized(repo, signal)
      const data = page(result.items, query, result.key)
      history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
      return envelope({ ...result.comparison, ...data }, repo.checkout.target, query.generation)
    })
  })
  server.get(targetPath + '/compare-working', async (request, reply) => {
    const query = compareWorkingQuerySchema
      .extend({ limit: integer(1, 100).default(100) })
      .parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const { from, generation } = query
      const traversal = await history.pin(repo, generation, from, signal)
      const result = await compareWorking(git, repo, traversal.nonce, from, signal)
      await authorized(repo, signal)
      const data = page(result.items, query, result.snapshot)
      const working = { snapshot: result.snapshot, from }
      history.issue(traversal, data.items, result.pairs, undefined, working)
      return envelope({ ...working, ...data }, repo.checkout.target, generation)
    })
  })
  server.get(targetPath + '/statistics', async (request, reply) => {
    const query = statisticsQuerySchema.parse(request.query)
    const repo = registeredRequest(request)
    return whileConnected(reply, async (signal) => {
      await authorized(repo, signal)
      const { data, generation } = await repositoryStatistics(git, repo, query, signal)
      await authorized(repo, signal)
      return envelope(data, repo.checkout.target, generation)
    })
  })
  server.get(targetPath + '/avatars', async (request, reply) => {
    const { generation, oids } = avatarQuerySchema.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const data = await whileConnected(reply, (signal) =>
      history.avatars(repo, generation, [...new Set(oids)], signal),
    )
    return envelope(data, repo.checkout.target, generation)
  })
  server.get(targetPath + '/commits/:oid', async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const { generation } = commitQuery.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    const { data, traversal } = await whileConnected(reply, (signal) =>
      history.detail(repo, oid, generation, signal),
    )
    return envelope(data, repo.checkout.target, traversal.generation)
  })
  server.get(targetPath + '/commits/:oid/changes', async (request, reply) => {
    const { oid } = commitParams.parse(request.params)
    const query = commitChangesQuery.parse(request.query)
    const repo = await authorized(registeredRequest(request))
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
    history.issue(result.traversal, data.items, result.pairs, result.rawPaths)
    return envelope(data, repo.checkout.target, result.traversal.generation)
  })
  function pinnedFile<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    query: { generation: string; oid: string; pathId?: string },
    read: (input: Parameters<typeof files.tree>[0], path: Buffer | undefined) => Promise<T>,
  ) {
    return whileConnected(reply, async (signal) => {
      const repo = await authorized(registeredRequest(request), signal)
      const { generation, oid, pathId } = query
      const traversal = await history.pin(repo, generation, oid, signal)
      const target = repo.checkout.target
      const path =
        pathId && (history.path(repo, pathId) ?? previous.get(target.worktree)?.paths.get(pathId))
      if (pathId && !path)
        throw new ReadError(
          404,
          'PATH_MISSING',
          'This path is unavailable in the selected revision.',
        )
      const result = await read({ repo, traversal, oid, signal }, path || undefined)
      await authorized(repo, signal)
      await history.pin(repo, generation, oid, signal)
      return envelope(result, target, generation)
    })
  }
  server.get(targetPath + '/tree', async (request, reply) => {
    const query = treeQuery.parse(request.query)
    return pinnedFile(request, reply, query, (input, path) => files.tree(input, path, query))
  })
  server.get(targetPath + '/blob', async (request, reply) =>
    pinnedFile(request, reply, blobQuery.parse(request.query), (input, path) =>
      files.blob(input, path!),
    ),
  )
  server.get(targetPath + '/file-history', async (request, reply) => {
    const query = fileHistoryQuery.parse(request.query)
    return pinnedFile(request, reply, query, (input, path) =>
      files.fileHistory(input, path!, query),
    )
  })
  server.get(targetPath + '/blame', async (request, reply) => {
    const query = blameQuery.parse(request.query)
    return pinnedFile(request, reply, query, (input, path) => files.blame(input, path!, query))
  })
  server.get(targetPath + '/events', async (request, reply) => {
    empty.parse(request.query)
    const repo = await authorized(registeredRequest(request))
    if (reply.raw.destroyed) return
    const lastId = request.headers['last-event-id']
    reply.hijack()
    const response = reply.raw
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no',
    })
    const send = (frame: string) => {
      if (!response.destroyed && !response.write(frame)) response.destroy()
    }
    const stop = events.subscribe(
      repo,
      () => authorized(repo),
      {
        send: (frame) =>
          send(
            frame.event === 'watch'
              ? `event: watch\ndata: ${frame.data.mode}\n\n`
              : `id: ${eventId(frame.data)}\nevent: invalidation\ndata: ${JSON.stringify(frame.data)}\n\n`,
          ),
        end: () => response.destroy(),
        heartbeat: () => send(': heartbeat\n\n'),
      },
      typeof lastId === 'string' ? lastId : undefined,
    )
    response.once('close', stop)
  })
  server.get(targetPath + '/diff', async (request, reply) => {
    const query = diffQuery.parse(request.query)
    const repo = registeredRequest(request)
    const target = repo.checkout.target
    const historical = history.comparison(repo, query.comparisonId)
    if (historical) {
      return whileConnected(reply, async (signal) => {
        await authorized(repo, signal)
        const working = historical.working
        if (!working) {
          const data = await preview(git, repo, historical.pair, query, signal)
          return envelope(data, target, historical.generation)
        }
        const read = () => compareWorking(git, repo, historical.nonce, working.from, signal)
        const before = await read()
        const pair = before.pairs.get(query.comparisonId)
        if (before.snapshot !== working.snapshot || !pair) throw stale()
        const data = await preview(git, repo, pair, query, signal)
        if ((await read()).snapshot !== working.snapshot) throw stale()
        await authorized(repo, signal)
        return envelope(data, target, working.snapshot)
      })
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
      const verified = await current(repo, signal)
      if (verified.status.snapshot !== snapshot.status.snapshot) throw stale()
      return envelope(data, repo.checkout.target, snapshot.status.snapshot)
    })
  })
  async function subscribe(
    target: Target,
    client: Parameters<typeof events.subscribe>[2],
    lastId: string | undefined,
    signal: AbortSignal,
  ) {
    const repo = await authorized(registered(target), signal)
    signal.throwIfAborted()
    return events.subscribe(repo, () => authorized(repo), client, lastId)
  }

  return {
    server,
    inspect,
    async worktrees(repo: Repository, signal?: AbortSignal) {
      const [output, head, names] = await Promise.all([
        git(repo.root, ['worktree', 'list', '--porcelain', '-z'], 1024 * 1024, signal),
        symbolicHead(git, repo, signal),
        git(repo.root, ['remote'], 64 * 1024, signal),
      ])
      const remotes = names
        .toString()
        .split('\n')
        .filter((name) => name && !/[\p{Cc}]/u.test(name))
      return {
        output,
        branch: head.startsWith('refs/heads/') ? head.slice('refs/heads/'.length) : undefined,
        remote: remotes.includes('origin') ? 'origin' : remotes[0],
      }
    },
    registerCheckout(repo: Repository) {
      const key = repo.checkout.target.worktree
      if (repo.checkout.target.host !== hostId) throw missing()
      const prior = repositories.get(key)
      if (prior?.identity === repo.identity) return
      if (prior) forget(prior.checkout.target)
      repositories.set(key, repo)
    },
    resolveLinks(resolver: LinkResolver) {
      link = resolver
    },
    forget,
    subscribe,
    async read(
      input: {
        target: Target
        resource: ReadResource
        oid?: string
        query: string
      },
      signal: AbortSignal,
      scope = hostId,
    ) {
      const { target, resource, query } = input
      const fields = targetSchema.parse(target)
      if (resource === 'navigator') {
        if (query) throw invalid()
        return { status: 200, body: await navigator(fields, scope, signal) }
      }
      const path = `${prefix}/hosts/${encodeURIComponent(fields.host)}/repositories/${encodeURIComponent(fields.repo)}/worktrees/${encodeURIComponent(fields.worktree)}`
      const commit = resource === 'commit' || resource === 'commitChanges'
      const leaf = commit
        ? 'commits/' + oidSchema.parse(input.oid) + (resource === 'commitChanges' ? '/changes' : '')
        : resource
      const response = await requestSignal.run(signal, () =>
        server.inject({
          url: path + '/' + leaf + query,
          headers: { host: '127.0.0.1', 'x-forkette': '1' },
        }),
      )
      return { status: response.statusCode, body: response.json() as unknown }
    },
  }

  function forget(target: Target) {
    const repo = registered(target)
    const key = repo.checkout.target.worktree
    repositories.delete(key)
    scans.get(key)?.controller.abort()
    events.forget(key)
    previous.delete(key)
    history.forget(key)
    for (const [handle, value] of expired) if (value === key) expired.delete(handle)
  }
}

export async function createServer(options: Options & LocalOptions) {
  if (options.localDataDirectory === undefined) return (await createGitService(options)).server
  const state = await statePath(options.localDataDirectory)
  const volumes = localLocations()
  const hostId = 'local'
  const service = await createGitService({
    ...options,
    hostId,
    localDataDirectory: state,
    repositories: [],
    origins: [],
    scope: volumes.scope,
    exactSafeDirectory: true,
  })
  try {
    const seeds = options.repositories.map((path) => resolve(path))
    const discovery = await createDiscovery(service, state, hostId, volumes, {
      registryFile: 'local-registrations.json',
      paths: seeds,
      addToSaved: options.addStartupRepositories,
      onSkipped: options.onSkippedStartupRepository,
    })
    const { server } = service
    server.get(localHostPath + '/locations', async (request) => {
      empty.parse(request.query)
      return envelope(await discovery.locations(hostId, seeds.map(dirname)))
    })
    server.post(localHostPath + '/browse', async (request, reply) => {
      empty.parse(request.query)
      const input = browseInputSchema.parse(request.body)
      return envelope(await connected(reply, (signal) => discovery.browse(hostId, input, signal)))
    })
    server.post(localHostPath + '/inspect', async (request, reply) => {
      empty.parse(request.query)
      const { handle } = inspectInputSchema.parse(request.body)
      return envelope(await connected(reply, (signal) => discovery.inspect(hostId, handle, signal)))
    })
    server.post(localHostPath + '/register', async (request, reply) => {
      empty.parse(request.query)
      const { handle } = inspectInputSchema.parse(request.body)
      return envelope(await connected(reply, (signal) => discovery.add(hostId, handle, signal)))
    })
    server.post(localHostPath + '/forget', async (request, reply) => {
      empty.parse(request.query)
      const { target } = forgetInputSchema.parse(request.body)
      if (target.host !== hostId) throw invalid()
      return envelope(await connected(reply, (signal) => discovery.forget(target, signal)))
    })
    return server
  } catch (error) {
    await service.server.close()
    throw error
  }
}
