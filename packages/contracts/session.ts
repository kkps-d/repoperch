import { z } from 'zod'
import { version, csr } from './version.ts'
const id = z.uuid()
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
export type SessionStatus = z.infer<typeof sessionSchema>
export type Pairing = z.infer<typeof pairingSchema>
