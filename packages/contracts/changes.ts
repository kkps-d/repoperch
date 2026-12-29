import { z } from 'zod'

const id = z.string().min(1)
export const changeSchema = z.object({
  pathId: id,
  displayPath: id,
  previousPath: id.optional(),
  previousPathId: id.optional(),
  directoryPathIds: z.array(id).optional(),
  kind: z.enum(['add', 'modify', 'delete', 'rename', 'copy', 'type', 'conflict', 'untracked']),
  oldMode: id.nullable(),
  newMode: id.nullable(),
  comparisonId: id,
  conflictPairs: z.array(z.object({ left: id, right: id, comparisonId: id })).optional(),
})
export type Change = z.infer<typeof changeSchema>
