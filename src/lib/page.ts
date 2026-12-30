import { z } from 'zod'
import { oidSchema, type ComparePage } from '@repoperch/contracts'
import type { AnyCheckout } from '@/data/model'

export const inspectorTabs = ['Commit', 'Changes', 'File Tree'] as const
export const searchModes = ['Message', 'Author', 'Path', 'Changed text'] as const
export type Page = z.infer<typeof pageSchema>
export function page(target: AnyCheckout): Page {
  return {
    view: 'All Commits',
    selected: target.live || target.head < 0 ? [] : [target.head],
    tab: 'Commit',
    parent: 'all',
    scope: null,
    path: '',
    side: 'Unstaged',
    file: target.live ? '' : (target.initialFile ?? ''),
    filter: '',
    search: '',
    mode: 'Refs',
    expanded: false,
    collapsed: false,
    pins: [],
  }
}

const index = z.int().nonnegative()
const scroll = z.object({
  top: z.number().nonnegative(),
  left: z.number().nonnegative(),
})
export const pageSchema = z.object({
  initialized: z.boolean().optional(),
  historyScroll: scroll.optional(),
  diffScroll: z.record(z.string(), scroll).optional(),
  view: z.enum(['Local Changes', 'All Commits']),
  selected: z.array(index),
  tab: z.enum(inspectorTabs),
  compareLocal: z.boolean().optional(),
  compareLocalPath: z.string().optional(),
  parent: z.union([index, z.literal('all')]),
  scope: index.nullable(),
  path: z.string(),
  treeDisplayPath: z.string().optional(),
  treeDirectoryPathIds: z.array(z.string()).optional(),
  side: z.string(),
  file: z.string(),
  historyOid: oidSchema.optional(),
  historySelection: z.array(oidSchema).min(3).optional(),
  comparison: z
    .object({
      base: oidSchema,
      tip: oidSchema,
      auto: z.boolean().optional(),
      mode: z.enum(['direct', 'merge-base']).optional(),
      mergeBase: oidSchema.optional(),
      pathId: z.string().optional(),
    })
    .optional(),
  historyPath: z.string().optional(),
  stashOid: oidSchema.optional(),
  filter: z.string(),
  search: z.string(),
  mode: z.enum(['Refs', ...searchModes]),
  expanded: z.boolean(),
  collapsed: z.boolean(),
  pins: z.array(z.string()),
})
export function swapComparison(
  comparison: NonNullable<Page['comparison']>,
  direction?: Pick<ComparePage, 'from' | 'to'>,
): NonNullable<Page['comparison']> {
  return {
    ...comparison,
    base: direction?.to ?? comparison.tip,
    tip: direction?.from ?? comparison.base,
    auto: undefined,
    mergeBase: undefined,
  }
}
