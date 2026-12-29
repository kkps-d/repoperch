import { z } from 'zod'
import { headSchema, upstreamSchema } from './history.ts'

export * from './history.ts'
export * from './groups.ts'
export * from './clones.ts'
export * from './files.ts'
export * from './changes.ts'
export * from './statistics.ts'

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
  linked: z.boolean().optional(),
  name: z.string(),
  displayPath: z.string(),
  bare: z.boolean(),
  objectFormat: z.enum(['sha1', 'sha256']),
})
const count = z.int().nonnegative()
export const statusSchema = z.object({
  snapshot: id,
  head: headSchema,
  upstream: upstreamSchema,
  counts: z.object({
    distinct: count,
    staged: count,
    unstaged: count,
    conflicts: count,
  }),
  operation: z.string().nullable(),
})
export const sideSchema = z.enum(['staged', 'unstaged', 'conflict'])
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
export const imagePreviewByteLimit = 2 * 1024 * 1024
export const imagePreviewEdgeLimit = 4096
export const imagePreviewPixelLimit = 8 * 1024 * 1024
const imageSchema = z
  .object({
    mediaType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
    base64: z
      .string()
      .max(4 * Math.ceil(imagePreviewByteLimit / 3))
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .refine((value) => value.length % 4 === 0),
    width: z.int().positive().max(imagePreviewEdgeLimit),
    height: z.int().positive().max(imagePreviewEdgeLimit),
  })
  .refine(({ width, height }) => width * height <= imagePreviewPixelLimit)
export type DiffImage = z.infer<typeof imageSchema>

function matchesEndpoint(endpoint: z.infer<typeof endpointSchema> | null, image: DiffImage | null) {
  if (!image || !endpoint) return !image && !endpoint
  const padding = image.base64.endsWith('==') ? 2 : image.base64.endsWith('=') ? 1 : 0
  const bytes = (image.base64.length / 4) * 3 - padding
  return bytes === endpoint.bytes && bytes <= imagePreviewByteLimit
}

export const diffSchema = z
  .object({
    comparisonId: id,
    left: endpointSchema.nullable(),
    right: endpointSchema.nullable(),
    kind: z.enum(['text', 'binary', 'large', 'symlink', 'submodule', 'lfs', 'mode', 'image']),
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
    images: z.object({ left: imageSchema.nullable(), right: imageSchema.nullable() }).optional(),
  })
  .refine(({ kind, images, left, right, before, after, hunks, truncated }) => {
    if (kind !== 'image') return !images
    return (
      !!images &&
      (left !== null || right !== null) &&
      !truncated &&
      before === null &&
      after === null &&
      hunks.length === 0 &&
      matchesEndpoint(left, images.left) &&
      matchesEndpoint(right, images.right)
    )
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
export type Diff = z.infer<typeof diffSchema>
export type Issue = z.infer<typeof issueSchema>
export type Page<T> = { items: T[]; nextCursor: string | null }
export type Envelope<T> = {
  data: T
  observedAt: string
  target?: Target
  generation?: string
}

export * from './events.ts'
export * from './lan.ts'
