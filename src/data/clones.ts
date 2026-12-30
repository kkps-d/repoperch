import type { QueryClient } from '@tanstack/react-query'
import { workingQuery } from './queries'
import {
  cloneGraphLimit,
  cloneSchema,
  type CloneObservation,
  type CloneCommit,
} from '@repoperch/contracts'
import { identity, type AnyCheckout, type Checkout } from './model'
import { request } from './api'

// Keep room for the active diff and history when an overview opens many Git reads.
const pending: Array<() => void> = []
let active = 0
async function queued<T>(signal: AbortSignal, read: () => Promise<T>) {
  signal.throwIfAborted()
  if (active >= 4)
    await new Promise<void>((resolve, reject) => {
      const next = () => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }
      const cancel = () => {
        const index = pending.indexOf(next)
        if (index >= 0) pending.splice(index, 1)
        reject(signal.reason)
      }
      pending.push(next)
      signal.addEventListener('abort', cancel, { once: true })
    })
  else active++
  try {
    signal.throwIfAborted()
    return await read()
  } finally {
    const next = pending.shift()
    if (next) next()
    else active--
  }
}

// A missing parameter asks for metadata. An empty parameter explicitly requests HEAD.
export async function readClone(
  item: AnyCheckout,
  branch: string | undefined,
  signal: AbortSignal,
  client: QueryClient,
): Promise<CloneObservation> {
  if (!item.live) return demoObservation(item, branch, signal, client)
  const url =
    '/hosts/' +
    encodeURIComponent(item.host) +
    '/repositories/' +
    encodeURIComponent(item.repo) +
    '/worktrees/' +
    encodeURIComponent(item.worktree) +
    '/clones'
  const result = await queued(signal, () =>
    request(
      url + (branch === undefined ? '' : '?branch=' + encodeURIComponent(branch)),
      cloneSchema,
      { signal },
    ),
  )
  if (!result.target || identity(result.target) !== identity(item))
    throw new Error('Unexpected clone observation')
  return result.data
}

export function demoGraph(item: Checkout, branch: string | undefined) {
  const tip = branch
    ? (item.refs.find((r) => r.group === 'Branches' && r.name === branch)?.tip ?? -1)
    : item.head
  const nodes = new Map<string, number>()
  const graph: CloneCommit[] = []
  const pending = branch !== undefined && tip >= 0 ? [tip] : []
  while (pending.length && nodes.size < cloneGraphLimit) {
    const index = pending.pop()!
    const rev = item.revision(index)
    if (nodes.has(rev.id)) continue
    nodes.set(rev.id, index)
    graph.push({
      oid: rev.id,
      subject: rev.subject,
      parents: rev.parents.map((i) => item.revision(i).id),
      authoredAt: rev.date.replace(' ', 'T') + ':00Z',
    })
    pending.push(...rev.parents)
  }
  return { nodes, graph, tip: tip < 0 ? null : item.revision(tip).id, limited: pending.length > 0 }
}

async function demoObservation(
  item: Checkout,
  branch: string | undefined,
  signal: AbortSignal,
  client: QueryClient,
): Promise<CloneObservation> {
  const { graph, tip, limited } = demoGraph(item, branch)
  signal.throwIfAborted()
  const files = item.bare ? {} : await client.ensureQueryData(workingQuery(item))
  const staged = files.Staged ?? [],
    unstaged = files.Unstaged ?? [],
    conflicts = files.Conflicts ?? []
  const untracked = unstaged.filter((f) => f.status === '?').length
  const oid = item.head < 0 ? null : item.revision(item.head).id
  return {
    head: !oid
      ? { kind: 'unborn', branch: item.branch }
      : item.branch === 'Detached'
        ? { kind: 'detached', oid }
        : { kind: 'branch', oid, branch: item.branch },
    branches: item.refs.filter((r) => r.group === 'Branches').map((r) => r.name),
    remotes: [{ name: 'origin', url: 'github.com/example/' + item.repo }],
    objectFormat: 'sha1',
    counts: item.bare
      ? null
      : {
          staged: staged.length,
          unstaged: unstaged.length - untracked,
          conflicts: conflicts.length,
          untracked,
          distinct: new Set([...staged, ...unstaged, ...conflicts].map((f) => f.path)).size,
        },
    graph,
    tip,
    limitation: limited ? 'limit' : null,
  }
}
