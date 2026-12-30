import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { oidSchema, type Status } from '@repoperch/contracts'
import { ReadError, stat, type Repository } from '@repoperch/discovery'
import { hash } from './hash.ts'
import { unavailable, unsupported } from './errors.ts'
import type { Git } from './runner.ts'
import { relatedHistory } from './related.ts'
const MiB = 1024 * 1024
const branchPrefix = 'refs/heads/'
export function lines(buffer: Buffer) {
  const entries = buffer.toString().split('\n')
  if (entries.pop() !== '') throw unavailable()
  return entries
}

export async function shallowFile(repo: Repository) {
  const path = join(repo.common, 'shallow')
  const info = await stat(path)
  if (!info) return Buffer.alloc(0)
  if (!info.isFile() || info.size > BigInt(MiB)) throw unsupported()
  return readFile(path)
}

export async function symbolicHead(git: Git, repo: Repository, signal?: AbortSignal) {
  return (
    await git(repo.root, ['symbolic-ref', '-q', 'HEAD'], 4096, signal, {
      allowedExitCodes: [1],
    })
  )
    .toString()
    .trimEnd()
}

export async function readRefs(
  git: Git,
  repo: Repository,
  signal?: AbortSignal,
  branchesOnly = false,
) {
  const symbolic = await symbolicHead(git, repo, signal)
  const headOid = (
    await git(
      repo.root,
      ['rev-parse', '--verify', '--quiet', symbolic ? 'HEAD' : 'HEAD^{commit}'],
      256,
      signal,
      {
        allowedExitCodes: [1],
      },
    )
  )
    .toString()
    .trimEnd()
  const output = await git(
    repo.root,
    [
      'for-each-ref',
      '--sort=refname',
      '--format=%(objectname)%00%(objecttype)%00%(refname)',
      'refs/heads',
      ...(branchesOnly ? [] : ['refs/remotes', 'refs/tags']),
    ],
    4 * MiB,
    signal,
  )
  const entries = lines(output).map((line) => line.split('\0'))
  const headEntry = entries.find((entry) => entry[2] === symbolic)
  let head: Status['head']
  if (symbolic.startsWith(branchPrefix)) {
    if ((headEntry?.[0] ?? '') !== headOid)
      throw new ReadError(409, 'BUSY', 'HEAD changed during the history read.', true)
    const branch = symbolic.slice(branchPrefix.length)
    if (headEntry && headEntry[1] !== 'commit') throw unavailable()
    head = headOid ? { kind: 'branch', branch, oid: headOid } : { kind: 'unborn', branch }
  } else {
    if (symbolic || !oidSchema.safeParse(headOid).success) throw unavailable()
    head = { kind: 'detached', oid: headOid }
  }

  let upstream: Status['upstream'] = null
  if (!branchesOnly && head.kind === 'branch') {
    const tracking = await git(
      repo.root,
      ['for-each-ref', '--count=1', '--format=%(upstream)%00%(upstream:track)', '--', symbolic],
      4096,
      signal,
    )
    const [ref, track] = tracking.toString().trimEnd().split('\0')
    if (ref) {
      const ahead = track.match(/ahead (\d+)/)
      const behind = track.match(/behind (\d+)/)
      const missing = track === '[gone]'
      const known = !missing && (!track || !!ahead || !!behind)
      upstream = {
        ref: ref.replace(/^refs\/(?:remotes|heads)\//, ''),
        ahead: known ? Number(ahead?.[1] ?? 0) : null,
        behind: known ? Number(behind?.[1] ?? 0) : null,
        state: missing ? 'missing' : known ? 'available' : 'unknown',
      }
    }
  }

  const annotated = [...new Set(entries.filter((entry) => entry[1] === 'tag').map(([oid]) => oid))]
  const peeled = new Map<string, string>()
  if (annotated.length) {
    // Only OIDs resolved by for-each-ref are sent to the batch reader.
    const targets = lines(
      await git(
        repo.root,
        ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
        4 * MiB,
        signal,
        {
          input: annotated.map((oid) => oid + '^{commit}\n').join(''),
        },
      ),
    )
    if (targets.length !== annotated.length) throw unavailable()
    for (const [index, entry] of targets.entries()) {
      const [oid, type] = entry.split(' ')
      if (type === 'commit' && oidSchema.safeParse(oid).success) peeled.set(annotated[index], oid)
    }
  }
  const refs = new Map<string, string[]>()
  if (head.kind === 'detached') refs.set(head.oid, ['HEAD'])
  for (const [oid, type, name] of entries) {
    const tip = type === 'commit' ? oid : peeled.get(oid)
    if (!tip) continue
    if (!oidSchema.safeParse(tip).success) throw unavailable()
    const labels = refs.get(tip)
    if (labels) labels.push(name)
    else refs.set(tip, [name])
  }
  const shallow = await shallowFile(repo)
  const related = branchesOnly
    ? { worktrees: [], stashes: [] }
    : await relatedHistory(git, repo, signal)
  for (const { oid } of related.worktrees) if (oid && !refs.has(oid)) refs.set(oid, [])
  const generation = hash(
    repo.checkout.target.worktree,
    JSON.stringify([head, upstream, [...refs]]),
    shallow,
  )
  return {
    generation,
    refs,
    head,
    upstream,
    shallow: new Set(lines(shallow)),
    ...related,
    names: entries.map(([, , name]) => name),
  }
}
