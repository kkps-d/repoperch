import { z } from 'zod'
export const agentProtocolVersion = 1
export const agentMessageLimit = 16 * 1024 * 1024
export const version = z.literal(agentProtocolVersion)
export const csr = z.string().min(1).max(8192)
