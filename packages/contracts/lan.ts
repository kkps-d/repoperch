import { z } from 'zod'
import { checkoutSchema, invalidationSchema, oidSchema, targetSchema } from './index.ts'

export const agentProtocolVersion = 1
export const agentMessageLimit = 16 * 1024 * 1024
const version = z.literal(agentProtocolVersion)
const id = z.uuid()
const handle = z.string().min(1).max(256)
const csr = z.string().min(1).max(8192)
export const hostNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}]+$/u)
export const pairInputSchema = z.strictObject({
  version,
  code: z.string().min(1).max(80),
  name: hostNameSchema,
  csr,
})
export const enrollmentSchema = z.object({
  hostId: id,
  certificate: z.string(),
  agentUrl: z.string().url(),
})
export const pairingSchema = z.object({
  code: z.string(),
  expiresAt: z.iso.datetime(),
  gateway: z.string().url(),
  fingerprint: z.string(),
})
export const sessionSchema = z.object({
  mode: z.literal('lan'),
  session: z.object({ userId: id, username: z.string(), csrfToken: z.string() }).nullable(),
})
export const directoryLocationSchema = z.object({
  name: z.string(),
  handle,
  displayPath: z.string(),
})
export const directoryEntrySchema = z.object({
  name: z.string(),
  kind: z.enum(['directory', 'file', 'link', 'other']),
  handle: handle.nullable(),
  candidate: z.boolean(),
  modifiedAt: z.iso.datetime().optional(),
  size: z.int().nonnegative().optional(),
})
export const locationsSchema = z.object({ items: z.array(directoryLocationSchema).max(256) })
export const directorySchema = z.object({
  location: directoryLocationSchema,
  breadcrumbs: z.array(directoryLocationSchema),
  parent: directoryLocationSchema.nullable(),
  items: z.array(directoryEntrySchema).max(250),
  nextCursor: handle.nullable(),
})
export const inspectionSchema = z.object({
  checkout: z.lazy(() => checkoutSchema),
  linked: z.array(directoryLocationSchema),
  branch: z.string().min(1).optional(),
  remote: z.string().min(1).optional(),
})
export const browseInputSchema = z.strictObject({
  handle,
  hidden: z.boolean().optional(),
  cursor: handle.optional(),
})
export const inspectInputSchema = z.strictObject({ handle })
export const forgetInputSchema = z.strictObject({ target: z.lazy(() => targetSchema) })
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
export type DirectoryLocation = z.infer<typeof directoryLocationSchema>
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>
export type Directory = z.infer<typeof directorySchema>
export type Inspection = z.infer<typeof inspectionSchema>
export type SessionStatus = z.infer<typeof sessionSchema>
export type Pairing = z.infer<typeof pairingSchema>
