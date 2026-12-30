import { z } from 'zod'

export const oidSchema = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
export const avatarBatchSize = 40
export const avatarQuerySchema = z.strictObject({
  generation: z.string().regex(/^[a-f0-9]{64}$/),
  oids: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(oidSchema).min(1).max(avatarBatchSize)),
})
export const avatarHashesSchema = z.record(oidSchema, z.string().regex(/^[a-f0-9]{64}$/))
const column = z.int().nonnegative()
const relatedCheckout = z.object({
  path: z.string(),
  name: z.string(),
  handle: z.string().nullable(),
  oid: oidSchema.nullable(),
})
export const navigatorSchema = z.object({
  refs: z.array(z.object({ name: z.string(), oid: oidSchema.nullable() })),
  remotes: z.array(z.string()),
  stashes: z.array(z.object({ name: z.string(), oid: oidSchema })),
  worktrees: z.array(
    relatedCheckout.extend({
      branch: z.string().nullable(),
      current: z.boolean(),
      main: z.boolean(),
      locked: z.boolean(),
    }),
  ),
  submodules: z.array(relatedCheckout),
})
export type NavigatorData = z.infer<typeof navigatorSchema>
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
export const searchQuerySchema = z.strictObject({
  generation: z.string().regex(/^[a-f0-9]{64}$/),
  mode: z.enum(['message', 'author', 'path', 'diff']),
  scope: z.enum(['repository', 'branch']),
  query: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^\0\r\n]+$/),
  cursor: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  limit: z.int().min(1).max(100).optional(),
})
export const searchPageSchema = z.object({
  items: z.array(commitSchema.extend({ paths: z.array(z.string()).max(10) })).max(100),
  nextCursor: z.string().nullable(),
  scanned: column,
  total: column,
  incomplete: z.boolean().optional(),
})
export type SearchQuery = z.infer<typeof searchQuerySchema>
export type SearchPage = z.infer<typeof searchPageSchema>

export type Commit = z.infer<typeof commitSchema>
export type GraphRow = z.infer<typeof graphRowSchema>
export type CommitDetail = z.infer<typeof commitDetailSchema>
export type HistoryPage = z.infer<typeof historyPageSchema>
