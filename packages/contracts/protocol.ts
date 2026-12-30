import { z } from 'zod'
import { version, csr } from './version.ts'
import { checkoutSchema } from './checkout.ts'
import { targetSchema } from './common.ts'
import { oidSchema } from './history.ts'
import { invalidationSchema } from './events.ts'
import { browseInputSchema, inspectInputSchema, forgetInputSchema } from './discovery.ts'
const id = z.uuid()
const idFields = { id }
const requestFields = { ...idFields, type: z.literal('request'), scope: z.string().min(1).max(128) }
export const optionalAgentReads = [
  'avatars',
  'search',
  'files',
  'compare',
  'compare-working',
  'statistics',
] as const

export const readResourceSchema = z.enum([
  'avatars',
  'navigator',
  'clones',
  'status',
  'changes',
  'history',
  'search',
  'compare',
  'compare-working',
  'statistics',
  'tree',
  'blob',
  'file-history',
  'blame',
  'commit',
  'commitChanges',
  'diff',
])
export const readInputSchema = z.strictObject({
  target: z.lazy(() => targetSchema),
  resource: readResourceSchema,
  query: z
    .string()
    .max(4096)
    .regex(/^(?:\?[^\r\n#]*)?$/),
  oid: z.lazy(() => oidSchema).optional(),
})
export const agentRequestSchema = z.discriminatedUnion('operation', [
  z.strictObject({ ...requestFields, operation: z.literal('read'), input: readInputSchema }),
  z.strictObject({ ...requestFields, operation: z.literal('roots'), input: z.strictObject({}) }),
  z.strictObject({ ...requestFields, operation: z.literal('browse'), input: browseInputSchema }),
  z.strictObject({ ...requestFields, operation: z.literal('inspect'), input: inspectInputSchema }),
  z.strictObject({ ...requestFields, operation: z.literal('add'), input: inspectInputSchema }),
  z.strictObject({ ...requestFields, operation: z.literal('forget'), input: forgetInputSchema }),
])
export const agentSubscribeSchema = z.strictObject({
  ...idFields,
  type: z.literal('subscribe'),
  target: z.lazy(() => targetSchema),
  lastEventId: z.string().max(128).optional(),
})
export const agentFrameSchema = z.discriminatedUnion('event', [
  z.strictObject({
    event: z.literal('watch'),
    data: z.strictObject({ mode: z.enum(['live', 'polling']) }),
  }),
  z.strictObject({ event: z.literal('invalidation'), data: z.lazy(() => invalidationSchema) }),
])
export const gatewayMessageSchema = z.union([
  z.strictObject({ type: z.literal('ready'), version }),
  agentRequestSchema,
  agentSubscribeSchema,
  z.strictObject({ ...idFields, type: z.literal('cancel') }),
])
export const agentMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('hello'),
    version,
    inventory: z.array(z.lazy(() => checkoutSchema)).max(1000),
  }),
  z.strictObject({ ...idFields, type: z.literal('renew'), csr }),
  z.strictObject({
    ...idFields,
    type: z.literal('result'),
    status: z.int().min(200).max(599),
    body: z.unknown(),
  }),
  z.strictObject({ ...idFields, type: z.literal('event'), frame: agentFrameSchema }),
  z.strictObject({ ...idFields, type: z.literal('end') }),
])

export type AgentMessage = z.infer<typeof agentMessageSchema>
export type GatewayMessage = z.infer<typeof gatewayMessageSchema>
export type AgentRequest = z.infer<typeof agentRequestSchema>
export type AgentFrame = z.infer<typeof agentFrameSchema>
export type ReadResource = z.infer<typeof readResourceSchema>
