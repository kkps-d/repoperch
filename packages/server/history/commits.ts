import { createHash } from 'node:crypto'
import { oidSchema, type Commit, type CommitDetail } from '@repoperch/contracts'
import { unavailable, type Git, type Repository } from '../git/index.ts'
import { iso, metadata, offset } from '../git/metadata.ts'
import { revisionMissing, type Traversal } from './traversal.ts'
import type { HistoryCache } from './cache.ts'
const MiB = 1024 * 1024
export async function commitParents(
  git: Git,
  repo: Repository,
  traversal: Traversal,
  oid: string,
  signal: AbortSignal,
) {
  const position = traversal.positions.get(oid)
  if (position === undefined) throw revisionMissing()
  let parents = traversal.order[position].split(' ').slice(1)
  if (traversal.shallow.has(oid)) {
    const object = await git(repo.root, ['cat-file', 'commit', oid], 8 * MiB, signal)
    parents = object
      .toString()
      .split('\n\n', 1)[0]
      .split('\n')
      .filter((line) => line.startsWith('parent '))
      .map((line) => line.slice(7))
  }
  if (parents.some((parent) => !oidSchema.safeParse(parent).success)) throw unavailable()
  return parents
}

export function commit(
  traversal: Traversal,
  fields: string[],
  expected: string,
  parents: string[],
): Commit {
  const [oid, author, date, subject] = fields
  if (oid !== expected || subject === undefined) throw unavailable()
  return {
    oid,
    parents,
    author,
    authoredAt: iso(date),
    subject,
    refs: traversal.refs.get(oid) ?? [],
  }
}

export function commitReader(git: Git, { current }: HistoryCache) {
  async function detail(
    repo: Repository,
    oid: string,
    generation: string | undefined,
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    const parents = await commitParents(git, repo, traversal, oid, signal)
    const fields = await metadata(git, repo, [oid], 'detail', signal)
    if (fields.length !== 7) throw unavailable()
    const node = commit(traversal, fields, oid, parents)
    const data: CommitDetail = {
      ...node,
      committer: fields[4],
      committedAt: iso(fields[5]),
      message: fields[6],
      authorOffsetMinutes: offset(fields[2]),
      committerOffsetMinutes: offset(fields[5]),
    }
    return { traversal, data }
  }

  async function pin(repo: Repository, generation: string, oid: string, signal: AbortSignal) {
    const traversal = await current(repo, signal, generation)
    if (!traversal.positions.has(oid)) throw revisionMissing()
    return traversal
  }

  async function avatars(
    repo: Repository,
    generation: string,
    oids: string[],
    signal: AbortSignal,
  ) {
    const traversal = await current(repo, signal, generation)
    if (oids.some((oid) => !traversal.positions.has(oid))) throw revisionMissing()
    const fields = await metadata(git, repo, oids, 'author', signal)
    if (fields.length !== oids.length * 5) throw unavailable()
    const hashes: Record<string, string> = {}
    for (const [index, oid] of oids.entries()) {
      if (fields[index * 5] !== oid) throw unavailable()
      const email = fields[index * 5 + 4].trim().toLowerCase()
      if (email) hashes[oid] = createHash('sha256').update(email).digest('hex')
    }
    return hashes
  }

  return { detail, pin, avatars }
}
