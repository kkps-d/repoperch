import { resolve } from 'node:path'
import { type Target } from '@repoperch/contracts'
import { createDiscovery, localLocations, statePath } from '@repoperch/discovery'
import { gitReader, type ReadGuard, type Repository } from './git/index.ts'
import { historyReader } from './history/reader.ts'
import { fileReader } from './files/reader.ts'
import { type LinkResolver } from './navigator.ts'
import { createRepositoryEvents } from './events/index.ts'
import { createRepositories } from './service/repositories.ts'
import { createSnapshots } from './service/snapshots.ts'
import { createPagination } from './service/pagination.ts'
import { createHttp } from './http/setup.ts'
import { createReads } from './service/reads.ts'
import { createAgentReader } from './agent.ts'
import { registerReadRoutes } from './http/reads.ts'
import { registerHostsRoutes } from './http/hosts.ts'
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
  let link: LinkResolver = async () => null
  const git = await gitReader(options.gitPath, options.exactSafeDirectory)
  const history = historyReader(git)
  const files = fileReader(git, history)
  const events = createRepositoryEvents()
  const repositories = await createRepositories(git, options)
  const snapshots = createSnapshots(git, repositories)
  const pagination = createPagination()
  const http = createHttp(options, repositories.registered)
  const { server } = http
  server.addHook('preClose', async () => events.close())

  const context = { ...http, git, history, files, events, repositories, snapshots, pagination }
  const reads = createReads(context, Boolean(options.scope), (scope, path) => link(scope, path))
  registerHostsRoutes(context, hostId, options)
  registerReadRoutes(server, hostId, reads)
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
    read: createAgentReader(hostId, reads),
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
