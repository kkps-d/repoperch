import { Button } from './components/ui/button'
import type { UseQueryResult } from '@tanstack/react-query'
import { ApiError } from './data/live'

export function ReadState({
  result,
  label,
  retry,
}: {
  result: UseQueryResult
  label: string
  retry?: () => void
}) {
  if (result.isError)
    return (
      <div className="flex items-center justify-center gap-3 p-4 text-destructive" role="alert">
        {result.data !== undefined && 'Showing cached data. '}Could not load {label}.
        {result.error instanceof ApiError && <span>{result.error.message}</span>}
        <Button
          variant="secondary"
          onClick={retry ?? (() => void result.refetch())}
          disabled={result.isFetching}
        >
          Retry
        </Button>
      </div>
    )
  return (
    <div className="flex items-center justify-center p-4 text-muted-foreground" role="status">
      Loading {label}…
    </div>
  )
}

export function EmptyInventory({ refresh, browse }: { refresh: () => void; browse?: () => void }) {
  return (
    <div className="flex flex-1 flex-wrap content-center items-center justify-center gap-3 p-4 text-muted-foreground">
      <span role="status">No repositories available</span>
      <Button variant="secondary" onClick={refresh}>
        Refresh
      </Button>
      {browse && (
        <Button variant="default" onClick={browse}>
          Browse folders
        </Button>
      )}
    </div>
  )
}
