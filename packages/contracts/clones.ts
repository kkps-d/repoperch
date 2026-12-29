import { z } from 'zod'
import { headSchema, oidSchema } from './history.ts'

export const cloneGraphLimit = 1024
const count = z.int().nonnegative()
const cloneCommitSchema = z.object({
  oid: oidSchema,
  parents: z.array(oidSchema),
  subject: z.string().max(512),
  authoredAt: z.iso.datetime(),
  shallow: z.literal(true).optional(),
})
export const cloneSchema = z.object({
  head: headSchema,
  branches: z.array(z.string().min(1)),
  remotes: z.array(z.object({ name: z.string().min(1), url: z.string().min(1) })),
  objectFormat: z.enum(['sha1', 'sha256']),
  counts: z
    .object({
      distinct: count,
      staged: count,
      unstaged: count,
      untracked: count,
      conflicts: count,
    })
    .nullable(),
  tip: oidSchema.nullable(),
  graph: z.array(cloneCommitSchema).max(cloneGraphLimit),
  limitation: z.enum(['shallow', 'limit', 'missing', 'timeout']).nullable(),
})
export type CloneObservation = z.infer<typeof cloneSchema>
export type CloneCommit = z.infer<typeof cloneCommitSchema>
export type CloneComparison = {
  relation:
    'same' | 'ahead' | 'behind' | 'diverged' | 'unrelated' | 'unknown' | 'missing' | 'incompatible'
  common: string | null
  left: CloneCommit[]
  right: CloneCommit[]
  leftCount: number | null
  rightCount: number | null
}

export function compareClones(a: CloneObservation, b: CloneObservation): CloneComparison {
  const result: CloneComparison = {
    relation: 'missing',
    common: null,
    left: [],
    right: [],
    leftCount: null,
    rightCount: null,
  }
  if (!a.tip || !b.tip) return result
  if (a.objectFormat !== b.objectFormat) return { ...result, relation: 'incompatible' }
  if (a.tip === b.tip)
    return {
      ...result,
      relation: 'same',
      common: a.tip,
      leftCount: 0,
      rightCount: 0,
    }

  // A full clone can supply parents omitted at the other clone's shallow boundary.
  const commits = new Map<string, CloneCommit>()
  for (const commit of [...a.graph, ...b.graph]) {
    if (!commits.has(commit.oid) || !commit.shallow) commits.set(commit.oid, commit)
  }
  function reachable(tip: string) {
    const seen = new Set([tip])
    for (const oid of seen) {
      for (const parent of commits.get(oid)?.parents ?? []) seen.add(parent)
    }
    return seen
  }
  const left = reachable(a.tip)
  const right = reachable(b.tip)
  const common = [...left].find((oid) => right.has(oid)) ?? null
  // An omitted ancestor can only affect exclusive counts if it lies on
  // a path that hasn't reached a common commit yet.
  function exclusive(side: Set<string>, other: Set<string>, observation: CloneObservation) {
    const unique = new Set([...side].filter((oid) => !other.has(oid)))
    if (
      observation.limitation === 'shallow' &&
      observation.graph.every((commit) => !commit.shallow)
    )
      return null
    for (const oid of unique) {
      const commit = commits.get(oid)
      if (!commit || commit.shallow) return null
    }
    return observation.graph.filter(({ oid }) => unique.has(oid))
  }
  const leftOnly = exclusive(left, right, a)
  const rightOnly = exclusive(right, left, b)
  if (left.has(b.tip)) result.relation = 'ahead'
  else if (right.has(a.tip)) result.relation = 'behind'
  else if (!leftOnly || !rightOnly) result.relation = 'unknown'
  else result.relation = common ? 'diverged' : 'unrelated'
  result.common = common
  if (leftOnly && rightOnly) {
    result.left = leftOnly
    result.right = rightOnly
    result.leftCount = result.left.length
    result.rightCount = result.right.length
  } else if (result.relation === 'ahead') result.rightCount = 0
  else if (result.relation === 'behind') result.leftCount = 0
  return result
}
