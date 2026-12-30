import { type Target } from '@forkette/contracts'
import { discover, missing, type Repository, type Git, type ReadGuard } from '../git/index.ts'
import { symbolicHead } from '../git/refs.ts'

type Options = { repositories: string[]; hostId?: string; scope?: ReadGuard }

export async function createRepositories(
  git: Git,
  options: Options,
  requestSignal: () => AbortSignal | undefined,
) {
  const hostId = options.hostId ?? 'local'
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

  function registered(target: Target) {
    const repo = repositories.get(target.worktree)
    if (!repo || target.host !== hostId || target.repo !== repo.checkout.target.repo)
      throw missing()
    return repo
  }

  async function authorized(repo: Repository, signal = requestSignal()) {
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

  async function worktrees(repo: Repository, signal?: AbortSignal) {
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
  }

  function registerCheckout(repo: Repository, forget: (target: Target) => void) {
    const key = repo.checkout.target.worktree
    if (repo.checkout.target.host !== hostId) throw missing()
    const prior = repositories.get(key)
    if (prior?.identity === repo.identity) return
    if (prior) forget(prior.checkout.target)
    repositories.set(key, repo)
  }

  function remove(target: Target) {
    const repo = registered(target)
    const key = repo.checkout.target.worktree
    repositories.delete(key)
    return key
  }

  return {
    inspect,
    worktrees,
    registerCheckout,
    remove,
    registered,
    authorized,
    list: () => [...repositories.values()].map((repo) => repo.checkout),
  }
}
