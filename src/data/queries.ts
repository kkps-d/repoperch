import { infiniteQueryOptions, QueryClient, queryOptions, skipToken } from '@tanstack/react-query'
import type { SearchQuery } from '@forkette/contracts'
import type { Page } from '../workspace'
import {
  identity,
  type AnyCheckout,
  type Checkout,
  type DiffOptions,
  type Inspection,
  type LiveCheckout,
  type Working,
} from './model'

export function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Infinity,
        gcTime: 60_000,
        retry: false,
        // A LAN service can be reachable even when the browser reports no internet.
        networkMode: 'always',
      },
    },
  })
}

export const targetKey = (t: AnyCheckout) => ['checkout', identity(t), t.generation] as const

export function workingQuery(t: AnyCheckout) {
  return queryOptions({
    queryKey: [...targetKey(t), 'working'],
    queryFn: t.live ? skipToken : ({ signal }) => t.working(signal),
    enabled: !t.live && !t.bare,
  })
}

export function snapshotQuery(t: AnyCheckout) {
  return queryOptions({
    queryKey: [...targetKey(t), 'snapshot'],
    queryFn: t.live ? ({ signal }) => t.snapshot(signal) : skipToken,
    enabled: t.live && !t.bare,
  })
}

export function diffQuery(t: LiveCheckout, options: DiffOptions) {
  return queryOptions({
    queryKey: [...targetKey(t), 'diff', options.snapshot, options],
    queryFn: ({ signal }) => t.diff(options, signal),
  })
}

export function historyQuery(t: LiveCheckout, stash?: string) {
  return infiniteQueryOptions({
    queryKey: [...targetKey(t), 'history', stash],
    initialPageParam: null as { cursor: string; generation: string } | null,
    queryFn: async ({ pageParam, signal }) => {
      const page = await t.history(pageParam?.cursor ?? null, signal, stash)
      if (pageParam && page.generation !== pageParam.generation)
        throw new Error('History changed between pages')
      return page
    },
    getNextPageParam: (page, _pages, _param, params) => {
      if (!page.nextCursor || params.some((param) => param?.cursor === page.nextCursor))
        return undefined
      return { cursor: page.nextCursor, generation: page.generation }
    },
    gcTime: 10 * 60_000,
  })
}

export function historyHeadQuery(t: LiveCheckout, stash?: string) {
  return queryOptions({
    queryKey: [...targetKey(t), 'history-head', stash],
    queryFn: ({ signal }) => t.history(null, signal, stash),
    staleTime: 0,
  })
}

export function commitQuery(t: LiveCheckout, generation: string, oid: string, renewal: number) {
  return queryOptions({
    queryKey: [...targetKey(t), 'commit', generation, oid, renewal],
    queryFn: ({ signal }) => t.commit(oid, generation, signal),
  })
}

export function commitChangesQuery(
  t: LiveCheckout,
  generation: string,
  oid: string,
  renewal: number,
  parent?: number,
) {
  return queryOptions({
    queryKey: [...targetKey(t), 'commit-changes', generation, oid, renewal, parent],
    queryFn: ({ signal }) => t.commitChanges(oid, generation, parent, signal),
  })
}

export function compareQuery(
  t: LiveCheckout,
  generation: string,
  renewal: number,
  comparison: NonNullable<Page['comparison']>,
) {
  const mode = comparison.mode ?? 'direct'
  const input = {
    generation,
    from: comparison.base,
    to: comparison.tip,
    mode,
    auto: mode === 'direct' && comparison.auto ? ('1' as const) : undefined,
    base: mode === 'merge-base' ? comparison.mergeBase : undefined,
  }
  return infiniteQueryOptions({
    queryKey: [...targetKey(t), 'compare', renewal, input],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await t.compare({ ...input, cursor: pageParam }, signal)
      const ordered = page.from === input.from && page.to === input.to
      const reversed = page.from === input.to && page.to === input.from
      if (page.mode !== mode || (!ordered && !(input.auto && reversed)))
        throw new Error('Unexpected comparison endpoints')
      if (page.nextCursor && page.nextCursor === pageParam)
        throw new Error('Repeated comparison cursor')
      return page
    },
    getNextPageParam: (page, _pages, _param, params) =>
      page.nextCursor && !params.includes(page.nextCursor) ? page.nextCursor : undefined,
  })
}

export function compareWorkingQuery(
  t: LiveCheckout,
  generation: string,
  from: string,
  observation: string | undefined,
  renewal: number,
  manualRefresh: number,
  retry: number,
) {
  return infiniteQueryOptions({
    queryKey: [
      ...targetKey(t),
      'compare-working',
      generation,
      from,
      observation,
      renewal,
      manualRefresh,
      retry,
    ],
    // Reopening a comparison must obtain fresh handles for the current checkout.
    gcTime: 0,
    initialPageParam: undefined as { cursor: string; snapshot: string } | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await t.compareWorking({ generation, from, cursor: pageParam?.cursor }, signal)
      if (page.from !== from || (pageParam && pageParam.snapshot !== page.snapshot))
        throw new Error('Unexpected working comparison')
      if (page.nextCursor && page.nextCursor === pageParam?.cursor)
        throw new Error('Repeated comparison cursor')
      return page
    },
    getNextPageParam: (page, _pages, _param, params) =>
      page.nextCursor && !params.some((param) => param?.cursor === page.nextCursor)
        ? { cursor: page.nextCursor, snapshot: page.snapshot }
        : undefined,
  })
}

export function searchQuery(t: AnyCheckout, mode: string, text: string) {
  return queryOptions({
    queryKey: [...targetKey(t), 'search', mode, text],
    queryFn: t.live ? skipToken : ({ signal }) => t.search(mode, text, signal),
    enabled: !t.live && !!text && mode !== 'Refs' && t.head >= 0,
    gcTime: 10_000,
  })
}

export function commitSearchQuery(
  t: LiveCheckout,
  generation: string,
  input: Pick<SearchQuery, 'mode' | 'scope' | 'query'>,
) {
  return infiniteQueryOptions({
    queryKey: [...targetKey(t), 'search', generation, input],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await t.search({ ...input, generation, cursor: pageParam }, signal)
      if (page.nextCursor && page.nextCursor === pageParam)
        throw new Error('Repeated search cursor')
      return page
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    gcTime: 10_000,
  })
}

export function inspectionQuery(t: Checkout, input: Inspection, files: Working, version: number) {
  const local = input.kind === 'working'
  return queryOptions({
    queryKey: [...targetKey(t), 'inspect', input, local ? version : null],
    queryFn: ({ signal }) => t.inspect(input, local ? files : undefined, signal),
  })
}

export function timelineQuery(t: Checkout, start: number, path: string) {
  return queryOptions({
    queryKey: [...targetKey(t), 'timeline', start, path],
    queryFn: ({ signal }) => t.timeline(start, path, signal),
  })
}
