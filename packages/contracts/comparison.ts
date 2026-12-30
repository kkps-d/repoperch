import { z } from 'zod'
import { changeSchema } from './changes.ts'
import { oidSchema } from './history.ts'
const handle = z.string().regex(/^[a-f0-9]{64}$/)
const comparison = {
  from: oidSchema,
  to: oidSchema,
  mode: z.enum(['direct', 'merge-base']),
}
export const compareQuerySchema = z.strictObject({
  ...comparison,
  generation: handle,
  base: oidSchema.optional(),
  auto: z.literal('1').optional(),
  cursor: handle.optional(),
  limit: z.int().min(1).max(100).optional(),
})
export const comparePageSchema = z.object({
  ...comparison,
  base: oidSchema.nullable(),
  bases: z.array(oidSchema).max(1024),
  status: z.enum(['ready', 'multiple', 'none', 'shallow']),
  items: z.array(changeSchema).max(100),
  nextCursor: handle.nullable(),
})
export type CompareQuery = z.infer<typeof compareQuerySchema>
export type ComparePage = z.infer<typeof comparePageSchema>

export const compareWorkingQuerySchema = z.strictObject({
  generation: handle,
  from: oidSchema,
  cursor: handle.optional(),
  limit: z.int().min(1).max(100).optional(),
})
export const compareWorkingPageSchema = z.object({
  from: oidSchema,
  snapshot: handle,
  items: z.array(changeSchema).max(100),
  nextCursor: handle.nullable(),
})
export type CompareWorkingQuery = z.infer<typeof compareWorkingQuerySchema>
export type CompareWorkingPage = z.infer<typeof compareWorkingPageSchema>
