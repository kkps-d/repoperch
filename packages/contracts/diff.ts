import { z } from 'zod'
const id = z.string().min(1)
const count = z.int().nonnegative()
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
export type Diff = z.infer<typeof diffSchema>
