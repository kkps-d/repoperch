import { isUtf8 } from 'node:buffer'
import { join } from 'node:path'
import type { Change } from '@repoperch/contracts'
import {
  hash,
  ReadError,
  stale,
  stat,
  unsupported,
  type Git,
  type Repository,
} from '../git/index.ts'
import { pathLabel, rawChanges, type RawChange } from '../git/raw-changes.ts'
import { blob, fileVersion, kinds, working, type Pair } from './status.ts'

const limit = 50000

async function indexVersion(repo: Repository) {
  if (await stat(join(repo.gitDir, 'index.lock')))
    throw new ReadError(409, 'BUSY', 'Git is updating the index.', true)
  const index = await stat(join(repo.gitDir, 'index'))
  return index ? fileVersion(index) : ''
}

export async function compareWorking(
  git: Git,
  repo: Repository,
  nonce: string,
  from: string,
  signal: AbortSignal,
) {
  if (repo.checkout.bare) throw unsupported()
  const before = await indexVersion(repo)
  const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
  const common = ['--raw', '-z', '--abbrev=' + width, '--no-ext-diff', '--no-textconv']
  // Compare Git links to the index without opening nested worktrees.
  const [worktree, index] = await Promise.all([
    git(
      repo.root,
      [
        '-c',
        'diff.autoRefreshIndex=false',
        'diff',
        ...common,
        '--ignore-submodules=all',
        '--find-renames',
        '-l1000',
        '--numstat',
        from,
        '--',
      ],
      undefined,
      signal,
      { workingTree: true },
    ),
    git(
      repo.root,
      [
        'diff',
        '--cached',
        ...common,
        '--ignore-submodules=none',
        '--no-renames',
        '--diff-filter=ACDMRT',
        from,
        '--',
      ],
      undefined,
      signal,
    ),
  ])
  const records = new Map<string, { path: Buffer; change: Change; pair: Pair }>()
  async function add(record: RawChange) {
    signal.throwIfAborted()
    const { path, previous, oldMode, newMode, oldId, newId, kind } = record
    const pathId = hash(repo.checkout.target.worktree, path)
    if (records.has(pathId)) return
    if (records.size >= limit) throw unsupported()
    const left = blob('From ' + from.slice(0, 8), oldMode, oldId)
    let right
    if (newMode !== '000000' && /^0+$/.test(newId)) {
      if (!isUtf8(path)) throw unsupported()
      right = await working(repo.root, path.toString(), newMode)
      if (!right) throw stale()
      right.label = 'Local Changes'
    } else {
      right = blob('Local Changes', newMode, newId)
    }
    const change: Change = {
      pathId,
      displayPath: pathLabel(path),
      previousPath: previous && pathLabel(previous),
      previousPathId: previous && hash(repo.checkout.target.worktree, previous),
      kind: kinds[kind],
      oldMode: left?.mode ?? null,
      newMode: right?.mode ?? null,
      comparisonId: '',
    }
    records.set(pathId, { path, change, pair: { left, right } })
  }
  // With submodules ignored, Git can report a file replaced by a gitlink as
  // deleted. The staged gitlink takes precedence over that deletion.
  for (const record of rawChanges(index, width, from)) {
    if (record.newMode === '160000' || (record.oldMode === '160000' && record.newMode === '000000'))
      await add(record)
  }
  // The raw listing can report a dirty stat entry even after the working
  // content was restored to the selected commit. Git omits it from numstat.
  const changed = new Set<string>()
  const candidates = Array.from(rawChanges(worktree, width, from, changed))
  for (const record of candidates) {
    if (record.kind === 'M' && !changed.has(record.path.toString('base64'))) continue
    await add(record)
  }
  if (before !== (await indexVersion(repo))) throw stale()
  const entries = Array.from(records.values()).sort((left, right) => left.path.compare(right.path))
  const snapshot = hash(
    nonce,
    from,
    worktree,
    index,
    JSON.stringify(entries.map(({ change, pair }) => [change.pathId, pair.right?.version])),
  )
  const items: Change[] = []
  const pairs = new Map<string, Pair>()
  for (const { change, pair } of entries) {
    change.comparisonId = hash(snapshot, change.pathId)
    items.push(change)
    pairs.set(change.comparisonId, pair)
  }
  return { snapshot, items, pairs }
}
