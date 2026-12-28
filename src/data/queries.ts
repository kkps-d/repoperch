import { QueryClient, queryOptions } from '@tanstack/react-query'
import { identity, type Checkout, type Inspection, type Working } from './model'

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

export const targetKey = (t: Checkout) => ['checkout', identity(t), t.generation] as const

export function workingQuery(t: Checkout) {
  return queryOptions({
    queryKey: [...targetKey(t), 'working'],
    queryFn: ({ signal }) => t.working(signal),
    enabled: !t.bare,
  })
}

export function searchQuery(t: Checkout, mode: string, text: string) {
  return queryOptions({
    queryKey: [...targetKey(t), 'search', mode, text],
    queryFn: ({ signal }) => t.search(mode, text, signal),
    enabled: !!text && mode !== 'Refs' && t.head >= 0,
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
