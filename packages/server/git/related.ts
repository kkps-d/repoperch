import { basename, isAbsolute, normalize } from 'node:path'
import { oidSchema } from '@repoperch/contracts'
import { samePath, type Repository } from '@repoperch/discovery'
import type { Git } from './runner.ts'
const limit = 4 * 1024 * 1024
export async function relatedHistory(git: Git, repo: Repository, signal?: AbortSignal) {
  const output = await git(repo.root, ['worktree', 'list', '--porcelain', '-z'], limit, signal)
  const worktrees = output
    .toString()
    .split('\0\0')
    .flatMap((record, i) => {
      const [first, ...fields] = record.split('\0')
      if (!first.startsWith('worktree ')) return []
      const path = normalize(first.slice(9))
      if (!isAbsolute(path)) return []
      const hash = fields.find((field) => field.startsWith('HEAD '))?.slice(5)
      const oid = hash && !/^0+$/.test(hash) && oidSchema.safeParse(hash).success ? hash : null
      const branch = fields.find((field) => field.startsWith('branch refs/heads/'))?.slice(18)
      return [
        {
          path,
          name: basename(path) || path,
          oid,
          branch: branch ?? null,
          current: samePath(repo.root, path),
          main: i === 0,
          locked: fields.some((field) => /^locked(?: |$)/.test(field)),
        },
      ]
    })
  const log = await git(
    repo.root,
    ['reflog', 'show', '--format=%H%x00%gs', 'refs/stash', '--'],
    limit,
    signal,
    { allowedExitCodes: [128] },
  )
  const stashes = log
    .toString()
    .split('\n')
    .flatMap((line, i) => {
      const [oid, message] = line.split('\0')
      return oidSchema.safeParse(oid).success
        ? [{ oid, name: 'stash@{' + i + '} ' + (message ?? '') }]
        : []
    })
  return { worktrees, stashes }
}
