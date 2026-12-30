import { AsyncLocalStorage } from 'node:async_hooks'
import { resolve } from 'node:path'
import { type Target } from '@forkette/contracts'
import { createDiscovery, localLocations, statePath } from '@forkette/discovery'
import { gitReader, type ReadGuard, type Repository } from './git/index.ts'
import { historyReader } from './history/reader.ts'
import { fileReader } from './files/reader.ts'
import { type LinkResolver } from './navigator.ts'
import { createRepositoryEvents } from './events/index.ts'
import { createRepositories } from './service/repositories.ts'
import { createSnapshots } from './service/snapshots.ts'
import { createPagination } from './service/pagination.ts'
import { createHttp } from './http/setup.ts'
import { createAgentReader } from './http/agent.ts'
import { registerHostsRoutes } from './http/hosts.ts'
import { createChangeReads } from './service/changes.ts'
import { registerChangesRoutes } from './http/changes.ts'
import { registerHistoryRoutes } from './http/history.ts'
import { registerCompareRoutes } from './http/compare.ts'
import { registerFilesRoutes } from './http/files.ts'
import { registerEventsRoutes } from './http/events.ts'
import { registerDiscoveryRoutes } from './http/discovery.ts'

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

export async function createGitService(options: Options & LocalOptions) {
  const hostId = options.hostId ?? 'local'
  const requestSignal = new AsyncLocalStorage<AbortSignal>()
  let link: LinkResolver = async () => null
  const git = await gitReader(options.gitPath, options.exactSafeDirectory)
  const history = historyReader(git)
  const files = fileReader(git, history)
  const events = createRepositoryEvents()
  const injectedSignal = () => requestSignal.getStore()
  const repositories = await createRepositories(git, options, injectedSignal)
  const snapshots = createSnapshots(git, repositories, injectedSignal)
  const pagination = createPagination()
  const http = createHttp(options, requestSignal, repositories.registered)
  const { server } = http
  server.addHook('preClose', async () => events.close())

  const context = { ...http, git, history, files, events, repositories, snapshots, pagination }
  const navigator = registerHostsRoutes(context, hostId, options, (scope, path) =>
    link(scope, path),
  )
  const changes = createChangeReads(context, Boolean(options.scope))
  registerChangesRoutes(server, changes)
  registerHistoryRoutes(context)
  registerCompareRoutes(context)
  registerFilesRoutes(context)
  registerEventsRoutes(context)

  const { registered, authorized } = repositories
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

  function forget(target: Target) {
    const key = repositories.remove(target)
    snapshots.forget(key)
    events.forget(key)
    history.forget(key)
  }

  return {
    server,
    inspect: repositories.inspect,
    worktrees: repositories.worktrees,
    registerCheckout(repo: Repository) {
      repositories.registerCheckout(repo, forget)
    },
    resolveLinks(resolver: LinkResolver) {
      link = resolver
    },
    forget,
    subscribe,
    read: createAgentReader(server, requestSignal, hostId, navigator, changes),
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
    registerDiscoveryRoutes(server, discovery, hostId, seeds)
    return server
  } catch (error) {
    await service.server.close()
    throw error
  }
}
