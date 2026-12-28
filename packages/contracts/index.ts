import { z } from 'zod'

const id = z.string().min(1)
export const targetSchema = z.object({ host: id, repo: id, worktree: id })
export type Target = z.infer<typeof targetSchema>
