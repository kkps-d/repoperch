import { realpath } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { filesystemIssue, ReadError } from './errors.ts'
import type { Handles } from './handles.ts'
import { samePath, stat } from './paths.ts'
import type { RepositoryAccess, Volumes } from './types.ts'
export function createInspection(
  server: RepositoryAccess,
  volumes: Volumes,
  { location, validated }: Handles,
  maxRegistrations: number,
) {
  server.resolveLinks(async (scope, path) => {
    try {
      if (!(await volumes.allows(path)) || !samePath(await realpath(path), path)) return null
      const marker = await stat(join(path, '.git'))
      if (
        !marker?.isFile() &&
        !marker?.isDirectory() &&
        !(
          (await stat(join(path, 'HEAD')))?.isFile() &&
          (await stat(join(path, 'objects')))?.isDirectory()
        )
      )
        return null
      return (await location(scope, path)).handle
    } catch (error) {
      if (filesystemIssue(error) instanceof ReadError) return null
      throw error
    }
  })

  async function inspect(scope: string, handle: string, signal: AbortSignal) {
    const folder = await validated(scope, handle)
    const repo = await server.inspect(folder.path, signal)
    await validated(scope, handle)
    return repo
  }

  async function inspectWithWorktrees(scope: string, handle: string, signal: AbortSignal) {
    const repo = await inspect(scope, handle, signal)
    const { output, branch, remote } = await server.worktrees(repo, signal)
    const linked = []
    for (const record of output.toString().split('\0\0')) {
      const [field] = record.split('\0')
      if (!field.startsWith('worktree ')) continue
      const path = normalize(field.slice(9))
      if (samePath(path, repo.root) || !(await volumes.allows(path))) continue
      try {
        if (samePath(await realpath(path), path)) linked.push(await location(scope, path))
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (!['ENOENT', 'EACCES', 'EPERM', 'TARGET_MISSING'].includes(code ?? '')) throw error
      }
      if (linked.length >= maxRegistrations) break
    }
    return { checkout: repo.checkout, linked, branch, remote }
  }

  return { inspect, inspectWithWorktrees }
}
