import { z } from 'zod'
import { targetSchema } from './common.ts'

export const invalidationAreaSchema = z.enum(['status', 'refs', 'paths', 'operation', 'resync'])
export const invalidationSchema = z.object({
  target: z.lazy(() => targetSchema),
  epoch: z.uuid(),
  sequence: z.int().nonnegative(),
  areas: z.array(invalidationAreaSchema).min(1),
  pathIds: z.array(z.string()).optional(),
})

export type InvalidationArea = z.infer<typeof invalidationAreaSchema>
export type Invalidation = z.infer<typeof invalidationSchema>

export function eventId(event: Pick<Invalidation, 'epoch' | 'sequence'>) {
  return `${event.epoch}:${event.sequence}`
}
