import { isAbsolute, join } from 'node:path'
import type { NavigatorData } from '@repoperch/contracts'
import type { Git, Repository } from './git/index.ts'
import type { readRefs } from './git/refs.ts'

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
