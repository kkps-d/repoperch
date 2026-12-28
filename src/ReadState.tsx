import { Button } from './components/ui/button'
import type { UseQueryResult } from '@tanstack/react-query'

export function ReadState({ result, label }: { result: UseQueryResult; label: string }) {
  if (result.isError)
    return (
      <div
        className="flex items-center justify-center gap-3 p-4 text-[var(--removed)]"
        role="alert"
      >
        {result.data !== undefined && 'Showing cached data. '}Could not load {label}.
        <Button onClick={() => void result.refetch()} disabled={result.isFetching}>
          Retry
        </Button>
      </div>
    )
  return (
    <div className="flex items-center justify-center p-4 text-[var(--muted)]" role="status">
      Loading {label}…
    </div>
  )
}

export function EmptyInventory({ refresh }: { refresh: () => void }) {
  return (
    <div
      role="status"
      className="flex flex-1 items-center justify-center gap-3 text-[var(--muted)]"
    >
      No repositories available <Button onClick={refresh}>Refresh</Button>
    </div>
  )
}
