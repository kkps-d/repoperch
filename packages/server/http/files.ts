import { type FastifyReply, type FastifyRequest } from 'fastify'
import { ReadError } from '../git/index.ts'
import { type RouteContext } from './context.ts'
import { envelope } from './setup.ts'
import { targetPath } from './paths.ts'
import { treeQuery, blobQuery, fileHistoryQuery, blameQuery } from './validation.ts'

export function registerFilesRoutes({
  server,
  registeredRequest,
  repositories,
  history,
  files,
  snapshots,
  whileConnected,
}: RouteContext) {
  const { authorized } = repositories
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
        pathId &&
        (history.path(repo, pathId) ?? snapshots.previous(target.worktree)?.paths.get(pathId))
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
}
