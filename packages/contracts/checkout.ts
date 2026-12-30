import { z } from 'zod'
import { headSchema, upstreamSchema } from './history.ts'
import { targetSchema } from './common.ts'
const id = z.string().min(1)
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
export type Host = z.infer<typeof hostSchema>
export type Checkout = z.infer<typeof checkoutSchema>
export type Status = z.infer<typeof statusSchema>
export type Side = z.infer<typeof sideSchema>
