import { createContext, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { MenuProvider } from '@/components/Menu'
import type { AnyCheckout, Change } from '@/data/model'
import type { Page } from '@/lib/page'
import { LiveTimeline } from './LiveTimeline'
import { Timeline } from './Timeline'
import type { FileRevision, InspectFileHandler } from './types'

export const InspectFile = createContext<InspectFileHandler | undefined>(undefined)

type LiveTools = {
  supported: boolean
  branch: string
  head?: string
  reveal: (oid: string, generation: string) => void
}

type HistoryRequest = {
  file: Change
  blame: boolean
  opener: HTMLElement | null
}

export function FileTools({
  children,
  live,
  target,
  state,
  update,
}: {
  target: AnyCheckout
  state: Page
  update: (patch: Partial<Page>) => void
  children: React.ReactNode
  live?: LiveTools
}) {
  const [request, setRequest] = useState<
    HistoryRequest &
      ({ kind: 'demo'; start: number } | { kind: 'live'; oid: string; revision?: FileRevision })
  >()
  if (target.live && !live?.supported) return children
  const inspect: InspectFileHandler = (file, blame, revision) => {
    const active = document.activeElement
    const common = { file, blame, opener: active instanceof HTMLElement ? active : null }
    if (target.live) {
      const oid = revision?.oid ?? live?.head
      if (oid) setRequest({ ...common, kind: 'live', oid, revision })
      return
    }
    const start =
      state.view === 'Local Changes' || state.compareLocal ? target.head : state.selected[0]
    setRequest({
      ...common,
      kind: 'demo',
      start:
        file.status === 'D' && state.view === 'All Commits'
          ? state.compareLocal
            ? state.selected[0]
            : (state.selected[1] ?? start)
          : start,
    })
  }
  const close = () => setRequest(undefined)
  return (
    <InspectFile.Provider
      value={target.live && state.view === 'Local Changes' && !live?.head ? undefined : inspect}
    >
      {children}
      {request && (
        <HistoryWindow close={close} opener={request.opener}>
          {request.kind === 'live' && target.live && live && (
            <LiveTimeline
              {...request}
              target={target}
              branch={live.branch}
              reveal={(oid, generation) => {
                close()
                live.reveal(oid, generation)
              }}
            />
          )}
          {request.kind === 'demo' && !target.live && (
            <Timeline
              {...request}
              target={target}
              reveal={(index) => {
                close()
                update({
                  view: 'All Commits',
                  tab: 'Commit',
                  selected: [index],
                  compareLocal: false,
                  parent: 'all',
                  scope: null,
                  expanded: false,
                  collapsed: false,
                  path: request.file.path,
                })
              }}
            />
          )}
        </HistoryWindow>
      )}
    </InspectFile.Provider>
  )
}

function HistoryWindow({
  opener,
  close,
  children,
}: {
  opener: HTMLElement | null
  close: () => void
  children: React.ReactNode
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="history-window"
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[role="menu"], .diff input')
          ) {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener?.isConnected && document.activeElement === document.body) opener.focus()
        }}
      >
        <DialogTitle className="sr-only">File history</DialogTitle>
        <MenuProvider>{children}</MenuProvider>
      </DialogContent>
    </Dialog>
  )
}
