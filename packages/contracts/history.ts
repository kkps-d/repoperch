import { z } from 'zod'

export const oidSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const column = z.int().nonnegative()
export const headSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unborn'), branch: z.string().min(1) }),
  z.object({
    kind: z.literal('branch'),
    branch: z.string().min(1),
    oid: oidSchema,
  }),
  z.object({ kind: z.literal('detached'), oid: oidSchema }),
])
export const upstreamSchema = z
  .object({
    ref: z.string().min(1),
    ahead: column.nullable(),
    behind: column.nullable(),
    state: z.enum(['available', 'missing', 'unknown']),
  })
  .nullable()
const commitSchema = z.object({
  oid: oidSchema,
  parents: z.array(oidSchema),
  subject: z.string(),
  author: z.string(),
  authoredAt: z.iso.datetime(),
  refs: z.array(z.string()),
})
export const graphRowSchema = commitSchema.extend({
  lane: column,
  color: column,
  connected: z.boolean(),
  incoming: column,
  outgoing: column,
  edges: z.array(
    z.object({
      from: column,
      to: column,
      color: column,
      boundary: z.boolean().optional(),
      parent: oidSchema.optional(),
      through: z.boolean().optional(),
    }),
  ),
})
export const commitDetailSchema = commitSchema.extend({
  message: z.string(),
  committer: z.string(),
  committedAt: z.iso.datetime(),
  authorOffsetMinutes: z.int(),
  committerOffsetMinutes: z.int(),
})
export const historyPageSchema = z.object({
  items: z.array(graphRowSchema),
  nextCursor: z.string().min(1).nullable(),
  head: headSchema,
  upstream: upstreamSchema,
})

export type Commit = z.infer<typeof commitSchema>
export type GraphRow = z.infer<typeof graphRowSchema>
export type CommitDetail = z.infer<typeof commitDetailSchema>
export type HistoryPage = z.infer<typeof historyPageSchema>
