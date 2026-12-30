import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { targetSchema } from '@repoperch/contracts'

export const api = '/api/v1'
export const hostPath = api + '/hosts/:host'
export const targetPath = hostPath + '/repositories/:repo/worktrees/:worktree'
export const tokenFormat = /^[a-f0-9]{64}$/
export const opaqueToken = () => randomBytes(32).toString('hex')
export const empty = z.strictObject({})
export const hostParams = z.object({ host: z.uuid() })
export const targetParams = targetSchema.extend({
  host: z.uuid(),
  repo: z.string().regex(tokenFormat),
  worktree: z.string().regex(tokenFormat),
})
export const envelope = <T>(data: T) => ({ data, observedAt: new Date().toISOString() })
