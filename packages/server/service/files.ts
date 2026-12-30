import { ReadError } from '../git/index.ts'
import { type ReadContext, type ReadRequest } from './context.ts'
import { envelope } from './response.ts'
import { treeQuery, blobQuery, fileHistoryQuery, blameQuery } from './validation.ts'

export function createFilesReads({ repositories, history, files, snapshots }: ReadContext) {
  const { authorized, registered } = repositories
  async function pinnedFile<T>(
    request: ReadRequest,
    query: { generation: string; oid: string; pathId?: string },
    read: (input: Parameters<typeof files.tree>[0], path: Buffer | undefined) => Promise<T>,
  ) {
    const { signal } = request
    const repo = await authorized(registered(request.target), signal)
    const { generation, oid, pathId } = query
    const traversal = await history.pin(repo, generation, oid, signal)
    const target = repo.checkout.target
    const path =
      pathId &&
      (history.path(repo, pathId) ?? snapshots.previous(target.worktree)?.paths.get(pathId))
    if (pathId && !path)
      throw new ReadError(404, 'PATH_MISSING', 'This path is unavailable in the selected revision.')
    const result = await read({ repo, traversal, oid, signal }, path || undefined)
    await authorized(repo, signal)
    await history.pin(repo, generation, oid, signal)
    return envelope(result, target, generation)
  }
  async function tree(request: ReadRequest) {
    const query = treeQuery.parse(request.query)
    return pinnedFile(request, query, (input, path) => files.tree(input, path, query))
  }
  async function blob(request: ReadRequest) {
    return pinnedFile(request, blobQuery.parse(request.query), (input, path) =>
      files.blob(input, path!),
    )
  }
  async function fileHistory(request: ReadRequest) {
    const query = fileHistoryQuery.parse(request.query)
    return pinnedFile(request, query, (input, path) => files.fileHistory(input, path!, query))
  }
  async function blame(request: ReadRequest) {
    const query = blameQuery.parse(request.query)
    return pinnedFile(request, query, (input, path) => files.blame(input, path!, query))
  }

  return { tree, blob, 'file-history': fileHistory, blame }
}
