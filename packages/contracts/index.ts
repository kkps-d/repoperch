import { z } from 'zod'

const id = z.string().min(1)
export const targetSchema = z.object({ host: id, repo: id, worktree: id })
export type Target = z.infer<typeof targetSchema>

export const hostSchema = z.object({
  id,
  name: z.string(),
  online: z.boolean(),
  lastContact: z.string().nullable(),
  capabilities: z.array(z.string()),
})
export const checkoutSchema = z.object({
  target: targetSchema,
  name: z.string(),
  displayPath: z.string(),
  bare: z.boolean(),
  objectFormat: z.enum(['sha1', 'sha256']),
})
const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const count = z.int().nonnegative()
export const statusSchema = z.object({
  snapshot: id,
  head: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('unborn'), branch: id }),
    z.object({ kind: z.literal('branch'), branch: id, oid }),
    z.object({ kind: z.literal('detached'), oid }),
  ]),
  upstream: z
    .object({
      ref: id,
      ahead: count.nullable(),
      behind: count.nullable(),
      state: z.enum(['available', 'missing', 'unknown']),
    })
    .nullable(),
  counts: z.object({
    distinct: count,
    staged: count,
    unstaged: count,
    conflicts: count,
  }),
  operation: z.string().nullable(),
})
export const sideSchema = z.enum(['staged', 'unstaged', 'conflict'])
export const changeSchema = z.object({
  pathId: id,
  displayPath: id,
  previousPath: id.optional(),
  kind: z.enum(['add', 'modify', 'delete', 'rename', 'copy', 'type', 'conflict', 'untracked']),
  oldMode: id.nullable(),
  newMode: id.nullable(),
  comparisonId: id,
  conflictPairs: z.array(z.object({ left: id, right: id, comparisonId: id })).optional(),
})
const endpointSchema = z.object({
  label: id,
  version: id,
  bytes: count.nullable(),
})
const diffLineSchema = z.object({
  kind: z.enum(['context', 'add', 'delete']),
  oldLine: count.nullable(),
  newLine: count.nullable(),
  text: z.string(),
  ending: z.enum(['lf', 'crlf', 'none']),
})
export const diffSchema = z.object({
  comparisonId: id,
  left: endpointSchema.nullable(),
  right: endpointSchema.nullable(),
  kind: z.enum(['text', 'binary', 'large', 'symlink', 'submodule', 'lfs', 'mode']),
  truncated: z.boolean(),
  hunks: z.array(
    z.object({
      oldStart: count,
      newStart: count,
      lines: z.array(diffLineSchema),
    }),
  ),
  before: z.string().nullable(),
  after: z.string().nullable(),
})
export const issueSchema = z.object({
  code: id,
  message: z.string(),
  retryable: z.boolean(),
  requestId: id,
})
export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: id.nullable() })
export const envelopeSchema = <T extends z.ZodType>(data: T) =>
  z.object({
    data,
    observedAt: z.iso.datetime(),
    target: targetSchema.optional(),
    generation: id.optional(),
  })

export type Host = z.infer<typeof hostSchema>
export type Checkout = z.infer<typeof checkoutSchema>
export type Status = z.infer<typeof statusSchema>
export type Side = z.infer<typeof sideSchema>
export type Change = z.infer<typeof changeSchema>
export type Diff = z.infer<typeof diffSchema>
export type Issue = z.infer<typeof issueSchema>
export type Page<T> = { items: T[]; nextCursor: string | null }
export type Envelope<T> = {
  data: T
  observedAt: string
  target?: Target
  generation?: string
}
