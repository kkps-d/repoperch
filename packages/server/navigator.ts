import { basename, isAbsolute, join, normalize } from 'node:path'
import { oidSchema, type NavigatorData } from '@forkette/contracts'
import { samePath, type Git, type Repository } from './git.ts'
import type { readRefs } from './history.ts'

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

export type LinkResolver = (scope: string, path: string) => Promise<string | null>

export async function navigatorData(
  git: Git,
  repo: Repository,
  state: Awaited<ReturnType<typeof readRefs>>,
  resolve: (path: string) => Promise<string | null>,
  signal: AbortSignal,
): Promise<NavigatorData> {
  const tips = new Map<string, string>()
  for (const [oid, labels] of state.refs) for (const label of labels) tips.set(label, oid)
  const refs = state.names.map((name) => ({ name, oid: tips.get(name) ?? null }))
  if (state.head.kind === 'unborn')
    refs.push({ name: 'refs/heads/' + state.head.branch, oid: null })
  const remotes = (await git(repo.root, ['remote'], 65536, signal))
    .toString()
    .split('\n')
    .filter(Boolean)
  const worktrees: NavigatorData['worktrees'] = []
  for (const item of state.worktrees) {
    signal.throwIfAborted()
    worktrees.push({ ...item, handle: item.current ? null : await resolve(item.path) })
  }
  const submodules: NavigatorData['submodules'] = []
  if (!repo.checkout.bare) {
    const index = await git(repo.root, ['ls-files', '--stage', '-z'], 32 * 1024 * 1024, signal)
    for (const record of index.toString().split('\0')) {
      const match = /^160000 ([a-f0-9]+) 0\t(.+)$/s.exec(record)
      if (!match) continue
      const [, oid, name] = match
      if (isAbsolute(name) || name.split(/[\\/]/).includes('..') || name.includes('\uFFFD'))
        continue
      signal.throwIfAborted()
      const path = join(repo.root, name)
      submodules.push({ name, oid, path, handle: await resolve(path) })
    }
  }
  return { worktrees, remotes, submodules, refs, stashes: state.stashes }
}
