import { z } from 'zod'
import { oidSchema, type ComparePage } from '@forkette/contracts'
import { identity, type AnyCheckout } from './data/model'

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
const pageSchema = z.object({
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

const settings = z.object({
  width: z.number().min(200).max(400),
  height: z.number().min(0).max(1),
  split: z.boolean(),
  hidden: z.boolean(),
})
const schema = settings.extend({
  active: z.string(),
  tabs: z.array(z.string()),
  recent: z.array(z.string()).optional(),
  pages: z.record(z.string(), z.object({ generation: z.string(), page: pageSchema })),
})
export type Workspace = z.infer<typeof settings> & {
  active: number
  tabs: number[]
  recent?: string[]
  pages: Page[]
}

export function serialize(targets: AnyCheckout[], state: Workspace) {
  const ids = targets.map(identity)
  return JSON.stringify({
    ...state,
    active: ids[state.active],
    tabs: state.tabs.map((i) => ids[i]),
    pages: Object.fromEntries(
      targets.map((t, i) => [ids[i], { generation: t.generation, page: state.pages[i] }]),
    ),
  })
}

export function restore(
  targets: AnyCheckout[],
  defaults: number[],
  raw?: string | null,
): Workspace {
  const open = [...new Set(defaults.filter((i) => targets[i]))]
  const initial = {
    tabs: open,
    active: open[0] ?? 0,
    pages: targets.map(page),
    width: 264,
    height: 0.52,
    split: false,
    hidden: false,
  }
  if (!raw) return initial
  try {
    const saved = schema.parse(JSON.parse(raw))
    const ids = targets.map(identity)
    const tabs = [...new Set(saved.tabs.map((id) => ids.indexOf(id)).filter((i) => i >= 0))]
    if (saved.tabs.length && !tabs.length) return initial
    const active = ids.indexOf(saved.active)
    const pages = targets.map((t, i) => {
      const entry = saved.pages[ids[i]]
      if (!entry || entry.generation !== t.generation) return initial.pages[i]
      const value = entry.page
      if (t.live)
        return {
          ...initial.pages[i],
          side: value.side,
          initialized: value.initialized ?? true,
          historyScroll: value.historyScroll,
          diffScroll: value.diffScroll,
          filter: value.filter,
          file: value.file,
          historyOid: value.historyOid,
          compareLocal:
            t.compareWorkingEnabled &&
            !t.bare &&
            !value.stashOid &&
            !!value.historyOid &&
            !value.historySelection &&
            !value.comparison &&
            value.compareLocal,
          compareLocalPath: value.compareLocalPath,
          historySelection:
            t.compareEnabled &&
            !value.stashOid &&
            value.historyOid &&
            value.historySelection?.includes(value.historyOid)
              ? value.historySelection
              : undefined,
          comparison:
            t.compareEnabled &&
            !value.stashOid &&
            value.comparison &&
            value.comparison.base !== value.comparison.tip &&
            (value.comparison.base === value.historyOid || value.comparison.tip === value.historyOid)
              ? value.comparison
              : undefined,
          stashOid: value.stashOid,
          historyPath: value.historyPath,
          view: t.bare || !value.initialized ? 'All Commits' : value.view,
          tab: value.tab === 'File Tree' && !t.filesEnabled ? 'Commit' : value.tab,
          path: t.filesEnabled ? value.path : '',
          treeDisplayPath: value.treeDisplayPath,
          treeDirectoryPathIds: value.treeDirectoryPathIds,
          parent: value.parent,
          expanded: !!value.historyOid && value.expanded,
          collapsed: value.collapsed,
        }
      if (t.bare && (value.view === 'Local Changes' || value.compareLocal)) return initial.pages[i]
      const graph = t.graph(null)
      const valid = (n: number) => graph.position(n) >= 0 && graph.position(n) < graph.count
      if (
        !value.selected.every(valid) ||
        (value.scope !== null && !t.refs.some((r) => r.tip === value.scope)) ||
        (t.head >= 0 && !value.selected.length) ||
        (!value.selected.length && value.expanded)
      )
        return initial.pages[i]
      return value
    })
    return {
      ...settings.parse(saved),
      tabs,
      recent: saved.recent?.filter((id) => ids.includes(id)),
      active: tabs.includes(active) ? active : (tabs[0] ?? 0),
      pages,
    }
  } catch {
    return initial
  }
}

export function initialWorkspace(targets: AnyCheckout[], defaults: number[], key: string) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw && key === 'forkette.mock.workspace.v2') {
      // v1 stored fixture positions. Convert once, before saving by stable identity.
      const legacy = localStorage.getItem('forkette.mock.workspace.v1')
      if (legacy) {
        const valid = index.max(targets.length - 1)
        const state = settings
          .extend({
            active: valid,
            tabs: z.array(valid),
            pages: z.array(pageSchema).length(targets.length),
          })
          .parse(JSON.parse(legacy))
        return restore(targets, defaults, serialize(targets, state))
      }
    }
    return restore(targets, defaults, raw)
  } catch {
    return restore(targets, defaults)
  }
}
