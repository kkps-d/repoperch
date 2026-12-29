import { z } from 'zod'

const date = z.iso.date()
const count = z.int().nonnegative()

export const statisticsQuerySchema = z
  .strictObject({ start: date.optional(), end: date.optional() })
  .refine(({ start, end }) => !start || !end || start <= end)

export const statisticsSchema = z.object({
  bounds: z.object({ start: date, end: date }).nullable(),
  shallow: z.boolean(),
  total: count,
  contributors: z.array(z.object({ name: z.string(), email: z.string(), count })),
  months: z.array(
    z.object({
      month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/),
      total: count,
      topCounts: z.array(count).max(5),
    }),
  ),
  weekdays: z.array(count).length(7),
  hours: z.array(count).length(24),
})

export type StatisticsQuery = z.infer<typeof statisticsQuerySchema>
export type Statistics = z.infer<typeof statisticsSchema>
