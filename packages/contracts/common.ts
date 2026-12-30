import { z } from 'zod'
const id = z.string().min(1)
export const targetSchema = z.object({ host: id, repo: id, worktree: id })
export type Target = z.infer<typeof targetSchema>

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

export type Issue = z.infer<typeof issueSchema>
export type Page<T> = { items: T[]; nextCursor: string | null }
export type Envelope<T> = {
  data: T
  observedAt: string
  target?: Target
  generation?: string
}
