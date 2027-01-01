import { randomUUID } from 'node:crypto'
import { hash, ReadError, unsupported, type Git, type Repository } from '../git/index.ts'
import { lines, readRefs } from '../git/refs.ts'
import type { Cursor } from './graph.ts'
const MiB = 1024 * 1024
export const revisionMissing = () =>
  new ReadError(404, 'REVISION_MISSING', 'This commit is unavailable in the selected history.')
type RefState = Omit<Awaited<ReturnType<typeof readRefs>>, 'names' | 'worktrees' | 'stashes'>
export type Traversal = RefState & {
  nonce: string
  target: string
  updated: number
  order: string[]
  branchOrder?: string[]
  orderBytes: number
  positions: Map<string, number>
  cursors: Map<string, Cursor>
  comparisons: string[]
}

export async function traversalRefs(
  git: Git,
  repo: Repository,
  signal: AbortSignal,
  stash?: string,
) {
  const refs = await readRefs(git, repo, signal)
  if (stash) {
    const index = refs.stashes.findIndex((item) => item.oid === stash)
    if (index < 0) throw revisionMissing()
    refs.refs.set(stash, ['stash@{' + index + '}'])
    refs.generation = hash(refs.generation, stash, String(index))
  }

  return refs
}

export async function loadOrder(git: Git, repo: Repository, refs: RefState, signal: AbortSignal) {
  const roots = [...refs.refs.keys()]
  return roots.length
    ? await git(
        repo.root,
        ['rev-list', '--date-order', '--parents', '--missing=allow-any', '--stdin', '--'],
        48 * MiB,
        signal,
        { input: roots.join('\n') + '\n' },
      )
    : Buffer.alloc(0)
}

export function createTraversal(repo: Repository, refs: RefState, output: Buffer): Traversal {
  const target = repo.checkout.target.worktree
  const order = lines(output)
  if (order.length > 250000) throw unsupported()
  const width = repo.checkout.objectFormat === 'sha1' ? 40 : 64
  const positions = new Map(order.map((row, position) => [row.slice(0, width), position]))
  return {
    generation: refs.generation,
    refs: refs.refs,
    head: refs.head,
    upstream: refs.upstream,
    shallow: refs.shallow,
    nonce: randomUUID(),
    target,
    order,
    orderBytes: output.length,
    positions,
    updated: Date.now(),
    cursors: new Map(),
    comparisons: [],
  }
}
