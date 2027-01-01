import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import type { UseQueryResult } from '@tanstack/react-query'
import { CircleAlert, FolderGit2, type LucideIcon } from 'lucide-react'
import { ApiError } from '@/data/api'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { Button } from './ui/button'
import { Empty, EmptyContent } from './ui/empty'
import { Spinner } from './ui/spinner'

export function useDelayedPending(pending: boolean) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!pending) {
      setVisible(false)
      return
    }
    const timer = window.setTimeout(() => setVisible(true), 150)
    return () => window.clearTimeout(timer)
  }, [pending])
  return pending && visible
}

// Keep the last successful value across snapshot keys, including a failed refresh.
export function useRetainedRead<T>(scope: string, data: T | undefined) {
  const previous = useRef<{ scope: string; data: T }>(undefined)
  useLayoutEffect(() => {
    if (data !== undefined) previous.current = { scope, data }
  }, [scope, data])
  return data ?? (previous.current?.scope === scope ? previous.current.data : undefined)
}

export type Notify = (text: string, tone?: 'info' | 'error') => void

// Short-lived results belong to the checkout that started the operation.
export function useStatusMessage(scope: string) {
  const [message, setMessage] = useState<{ scope: string; text: string; tone: string }>()
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(undefined), 3000)
    return () => window.clearTimeout(timer)
  }, [message])
  const notify: Notify = (text, tone = 'info') => setMessage({ scope, text, tone })
  return { notify, message: message?.scope === scope ? message : undefined }
}

// Descendant queries share a fixed status area outside the resizable panes.
export const StatusArea = createContext<HTMLElement | null>(null)

export function PaneStatus({ children }: { children: ReactNode }) {
  const area = useContext(StatusArea)
  return area ? createPortal(children, area) : null
}

export function PendingState({
  children,
  inline = false,
}: {
  children: ReactNode
  inline?: boolean
}) {
  const visible = useDelayedPending(true)
  if (!visible) return null
  return (
    <span role="status" className={inline ? 'pending-inline' : 'pending-state'}>
      <span className="pending-inline">
        <Spinner />
        {children}
      </span>
    </span>
  )
}

export function ReadError({
  children,
  detail,
  actions,
  cached,
}: {
  children: ReactNode
  detail?: ReactNode
  actions?: ReactNode
  cached?: boolean
}) {
  return (
    <Alert className="read-error" data-cached={cached || undefined}>
      <CircleAlert size={17} aria-hidden />
      <div className="read-message">
        <AlertTitle>{children}</AlertTitle>
        {detail && <AlertDescription>{detail}</AlertDescription>}
      </div>
      {actions && <div className="read-actions">{actions}</div>}
    </Alert>
  )
}

export function ReadState({
  result,
  label,
  retry,
  cached = result.data !== undefined,
}: {
  result: UseQueryResult
  label: string
  retry?: () => void
  cached?: boolean
}) {
  if (result.isError) {
    const reason = result.error instanceof ApiError ? result.error.message : undefined
    return (
      <ReadError
        cached={cached}
        detail={[cached && 'Showing cached data.', reason].filter(Boolean).join(' ')}
        actions={
          <Button
            variant="secondary"
            onClick={retry ?? (() => void result.refetch())}
            disabled={result.isFetching}
          >
            Retry
          </Button>
        }
      >
        Could not load {label}.
      </ReadError>
    )
  }
  return <PendingState>Loading {label}…</PendingState>
}

export function EmptyState({
  icon: Icon,
  children,
  actions,
}: {
  icon: LucideIcon
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <Empty>
      <Icon size={22} strokeWidth={1.6} aria-hidden />
      <span role="status">{children}</span>
      {actions && <EmptyContent>{actions}</EmptyContent>}
    </Empty>
  )
}

export function EmptyInventory({ refresh, browse }: { refresh: () => void; browse?: () => void }) {
  return (
    <EmptyState
      icon={FolderGit2}
      actions={
        <>
          <Button variant="secondary" onClick={refresh}>
            Refresh
          </Button>
          {browse && (
            <Button variant="default" onClick={browse}>
              Browse folders
            </Button>
          )}
        </>
      }
    >
      No repositories available
    </EmptyState>
  )
}
