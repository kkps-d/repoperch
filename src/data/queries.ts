import { QueryClient, queryOptions, skipToken } from '@tanstack/react-query'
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

export function searchQuery(t: AnyCheckout, mode: string, text: string) {
  return queryOptions({
    queryKey: [...targetKey(t), 'search', mode, text],
    queryFn: t.live ? skipToken : ({ signal }) => t.search(mode, text, signal),
    enabled: !t.live && !!text && mode !== 'Refs' && t.head >= 0,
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
