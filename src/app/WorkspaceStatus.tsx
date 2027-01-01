import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PendingState, ReadState, useDelayedPending } from '@/components/ReadState'
import { Button } from '@/components/ui/button'
import { CloneStatus } from '@/features/clones/CloneControls'
import type { WorkspaceState } from './use-workspace'

function ConnectionIndicator({ workspace }: { workspace: WorkspaceState }) {
  const { target, events, disconnected, hostName, working } = workspace
  const updating = useDelayedPending(working.isFetching && !!working.data)
  const state = disconnected ? 'stale' : target.live ? events.state : 'live'
  const label = {
    stale: 'Offline',
    unavailable: 'Unavailable',
    polling: 'Polling',
    connecting: 'Connecting',
    live: updating ? 'Updating…' : 'Connected',
  }[state]
  return (
    <span className="connection" role="status" data-state={state} title={hostName(target.host)}>
      <span className="dot" aria-hidden />
      {label}
    </span>
  )
}

function ConnectionDetails({ workspace }: { workspace: WorkspaceState }) {
  const { target, events, disconnected, hostName, live, observed, setSimulate } = workspace
  const lastContact = events.lastContact && new Date(events.lastContact).toLocaleTimeString()
  const lost = target.live && events.state === 'stale'
  const unavailable = target.live && events.state === 'unavailable'
  if (!live && !disconnected && !lost && !unavailable) return null
  return (
    <div className="connection-details">
      {live && (
        <Button
          aria-live="polite"
          title="Pause simulated updates"
          onClick={() => setSimulate(false)}
        >
          Live demo · {observed || 'Waiting'}
        </Button>
      )}
      {disconnected && (
        <span role="status">{hostName(target.host)} offline · Showing cached results</span>
      )}
      {!disconnected && lost && (
        <span role="status">
          Connection lost · Showing cached results
          {lastContact && ' · Last contact ' + lastContact}
        </span>
      )}
      {!disconnected && unavailable && <span role="status">Checkout updates unavailable</span>}
    </div>
  )
}

export function WorkspaceStatus({
  workspace,
  inventoryError,
  setArea,
}: {
  workspace: WorkspaceState
  inventoryError?: ReactNode
  setArea: (area: HTMLDivElement | null) => void
}) {
  const {
    checkoutKey,
    target,
    state,
    view,
    visible,
    overview,
    comparing,
    clones,
    showWorking,
    working,
    message,
    refreshing,
  } = workspace
  const viewport = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState({ left: false, right: false })

  // The portal can add or remove notices independently of the workspace render.
  useLayoutEffect(() => {
    const el = viewport.current!
    const measure = () => {
      const left = el.scrollLeft > 1
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setOverflow((old) => (old.left === left && old.right === right ? old : { left, right }))
    }
    el.scrollLeft = 0
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    observer.observe(el.firstElementChild!)
    el.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [checkoutKey, overview, comparing])

  const reviewing = visible && !overview && !comparing
  const cloneView = overview || comparing
  return (
    <footer className="workspace-status" aria-label="Workspace status">
      {visible && !overview && <ConnectionIndicator workspace={workspace} />}
      <div className="status-viewport" ref={viewport}>
        <div className="status-items" ref={setArea}>
          {inventoryError}
          {cloneView && clones.props.error && <CloneStatus props={clones.props} />}
          {cloneView && clones.props.refreshing && (
            <PendingState inline>Updating clones…</PendingState>
          )}
          {reviewing && state.stashOid && state.view === 'All Commits' && (
            <div className="banner history-banner">
              Stash comparison
              <Button onClick={() => view('All Commits')}>Return to All Commits</Button>
            </div>
          )}
          {reviewing && showWorking && (working.data || target.bare) && working.isError && (
            <ReadState result={working} label="local changes" />
          )}
          {reviewing && showWorking && working.data && working.isFetching && !working.isError && (
            <PendingState inline>Updating local changes…</PendingState>
          )}
          {message && !refreshing && !cloneView && (
            <span className="operation-status" data-tone={message.tone} role="status">
              {message.text}
            </span>
          )}
          {visible && !overview && <ConnectionDetails workspace={workspace} />}
          {reviewing && refreshing && (
            <span className="refresh-status">
              <PendingState inline>Refreshing…</PendingState>
            </span>
          )}
        </div>
        {reviewing && (
          <span className="truncate" title={target.path}>
            {target.path}
          </span>
        )}
      </div>
      {(overflow.left || overflow.right) && (
        <div className="status-scroll">
          <Button
            size="icon-sm"
            aria-label="Previous status messages"
            disabled={!overflow.left}
            onClick={() => viewport.current?.scrollBy({ left: -viewport.current.clientWidth })}
          >
            <ChevronLeft size={15} />
          </Button>
          <Button
            size="icon-sm"
            aria-label="More status messages"
            disabled={!overflow.right}
            onClick={() => viewport.current?.scrollBy({ left: viewport.current.clientWidth })}
          >
            <ChevronRight size={15} />
          </Button>
        </div>
      )}
    </footer>
  )
}
