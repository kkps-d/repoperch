import { missing, type Repository, type Git } from '../git/index.ts'
import { scan, type Snapshot } from '../changes/status.ts'
import { type createRepositories } from './repositories.ts'

export function createSnapshots(
  git: Git,
  repositories: Pick<Awaited<ReturnType<typeof createRepositories>>, 'registered' | 'authorized'>,
  requestSignal: () => AbortSignal | undefined,
) {
  const { registered, authorized } = repositories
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

  // Share concurrent scans, but let each caller cancel independently.
  async function current(repo: Repository, signal = requestSignal()) {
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

  function forget(key: string) {
    scans.get(key)?.controller.abort()
    previous.delete(key)
    for (const [handle, value] of expired) if (value === key) expired.delete(handle)
  }

  return {
    current,
    forget,
    previous: (key: string) => previous.get(key),
    isExpired: (handle: string, key: string) => expired.get(handle) === key,
  }
}
