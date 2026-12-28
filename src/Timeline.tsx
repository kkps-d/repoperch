import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { createContext, useState, useRef } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { saveFile } from './saveFile'
import { useQuery } from '@tanstack/react-query'
import { timelineQuery } from './data/queries'
import { ReadState } from './ReadState'
import type { Change, Checkout, Entry } from './data/model'
import { Action, Icon } from './controls'
import { FileIcon } from './FileIcon'
import { MenuProvider, useMenu, copy } from './Menu'
import { Diff, lines, sourceLine } from './Diff'
import type { Props } from './Review'
const badges: Record<string, [string, string]> = {
  '?': ['+', 'Untracked'],
  A: ['+', 'Added'],
  D: ['−', 'Deleted'],
  M: ['M', 'Modified'],
  T: ['T', 'Type changed'],
  '!': ['!', 'Conflict'],
  R: ['R', 'Renamed'],
  C: ['C', 'Copied'],
}
export function Status({ status }: { status: string }) {
  const [symbol, label] = badges[status] ?? [status, status]
  return (
    <Badge className={'status status-' + label} role="img" aria-label={label} title={label}>
      {symbol}
    </Badge>
  )
}

type Inspect = (file: Change, blame: boolean) => void
export const InspectFile = createContext<Inspect | undefined>(undefined)
export function FileTools({
  children,
  target,
  state,
  update,
}: Pick<Props, 'target' | 'state' | 'update'> & { children: React.ReactNode }) {
  const [request, setRequest] = useState<{
    file: Change
    blame: boolean
    start: number
    opener: HTMLElement | null
  }>()
  if (target.live) return children
  const inspect: Inspect = (file, blame) => {
    const start =
      state.view === 'Local Changes' || state.compareLocal ? target.head : state.selected[0]
    const active = document.activeElement
    setRequest({
      file,
      blame,
      opener: active instanceof HTMLElement ? active : null,
      start:
        file.status === 'D' && state.view === 'All Commits'
          ? state.compareLocal
            ? state.selected[0]
            : (state.selected[1] ?? start)
          : start,
    })
  }
  return (
    <InspectFile.Provider value={inspect}>
      {children}
      {request && (
        <HistoryWindow
          {...request}
          target={target}
          close={() => setRequest(undefined)}
          reveal={(index) => {
            setRequest(undefined)
            update({
              view: 'All Commits',
              tab: 'Commit',
              selected: [index],
              compareLocal: false,
              parent: 0,
              scope: null,
              expanded: false,
              collapsed: false,
              path: request.file.path,
            })
          }}
        />
      )}
    </InspectFile.Provider>
  )
}
type HistoryProps = {
  target: Checkout
  start: number
  file: Change
  blame: boolean
  close: () => void
  reveal: (index: number) => void
}
function HistoryWindow({ opener, ...props }: HistoryProps & { opener: HTMLElement | null }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="history-window"
        overlayClassName="overlay history-overlay"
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
        <MenuProvider>
          <Timeline {...props} />
        </MenuProvider>
      </DialogContent>
    </Dialog>
  )
}
function Timeline(props: HistoryProps) {
  const result = useQuery(timelineQuery(props.target, props.start, props.file.path))
  if (!result.data)
    return (
      <>
        <DialogClose asChild>
          <Button>Close</Button>
        </DialogClose>
        <ReadState result={result} label="file history" />
      </>
    )
  return (
    <>
      {result.isError && <ReadState result={result} label="file history" />}
      <Revisions {...props} entries={result.data} />
    </>
  )
}
function Revisions({ target, file, blame, reveal, entries }: HistoryProps & { entries: Entry[] }) {
  const [mode, setMode] = useState(blame ? 'Blame' : 'History')
  const [position, setPosition] = useState(
    blame && entries.length > 1 && entries[0].file.status === 'D' ? 1 : 0,
  )
  const [split, setSplit] = useState(false),
    [preview, setPreview] = useState(false)
  const [trail, setTrail] = useState<{ position: number; top: number }[]>([])
  const feed = useRef<HTMLDivElement>(null),
    source = useRef<HTMLDivElement>(null)
  const menu = useMenu()
  const selected = entries[position]
  const commit = selected && target.revision(selected.index)
  const pick = (i: number) => {
    if (i < 0 || i >= entries.length) return
    setPosition(i)
    if (source.current) source.current.scrollTop = 0
    feed.current?.children[i]?.scrollIntoView({ block: 'nearest' })
  }
  function follow(index: number) {
    setTrail([...trail, { position, top: source.current?.scrollTop ?? 0 }])
    pick(entries.findIndex((entry) => entry.index === index))
  }
  const back = () => {
    const last = trail.at(-1)
    if (!last) return
    setTrail(trail.slice(0, -1))
    pick(last.position)
    requestAnimationFrame(() => {
      if (source.current) source.current.scrollTop = last.top
    })
  }
  const dates = entries.map((e) =>
    Date.parse(target.revision(e.index).date.replace(' ', 'T') + 'Z'),
  )
  const oldest = dates.at(-1) ?? 0,
    span = dates[0] - oldest || 1
  return (
    <div
      className="timeline"
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || preview) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          pick(position + (e.key === 'ArrowUp' ? -1 : 1))
        }
        if (e.altKey && e.key === 'ArrowLeft') {
          e.preventDefault()
          back()
        }
      }}
    >
      <div className="timeline-head">
        <Action
          icon="left"
          label="Back to previous attribution"
          disabled={!trail.length}
          click={back}
        />
        <ToggleGroup
          type="single"
          aria-label="Revision view"
          value={mode}
          onValueChange={(value) => {
            if (value) setMode(value)
          }}
        >
          {['History', 'Blame', 'File'].map((m) => (
            <ToggleGroupItem key={m} value={m}>
              {m}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FileIcon path={file.path} />
        <strong className="truncate">{file.path}</strong>
        <div className="actions">
          <Icon name="branch" />
          {target.branch}
          <DialogClose asChild>
            <Button title="Close history" aria-label="Close history">
              <Icon name="close" />
            </Button>
          </DialogClose>
        </div>
      </div>
      {selected && commit ? (
        <>
          <div className="time-strip">
            {entries.map(({ index }, i) => (
              <button
                key={index}
                title={target.revision(index).date + ' · ' + target.revision(index).subject}
                aria-pressed={i === position}
                tabIndex={-1}
                style={{ left: 1 + (98 * (dates[i] - oldest)) / span + '%' }}
                onClick={() => pick(i)}
              />
            ))}
          </div>
          <div className="time-labels">
            <span>{target.revision(entries.at(-1)!.index).date.slice(0, 10)}</span>
            <Button onClick={() => reveal(selected.index)}>
              Reveal in Forkette · {commit.id.slice(0, 7)} ↗
            </Button>
            <span>{target.revision(entries[0].index).date.slice(0, 10)}</span>
          </div>
          <div className="history-body">
            <div className="scroll revisions-feed" ref={feed}>
              {entries.map(({ index, file }, i) => {
                const c = target.revision(index)
                return (
                  <button
                    key={index}
                    className={position === i ? 'chosen' : ''}
                    aria-current={position === i}
                    onClick={() => pick(i)}
                    onDoubleClick={() => reveal(index)}
                    onContextMenu={(e) => {
                      pick(i)
                      menu(e, [
                        ['Reveal in Forkette', () => reveal(index)],
                        ['Open', () => setMode('File')],
                        ['Save as…', () => saveFile(file)],
                        null,
                        ['Copy Commit SHA', () => copy(c.id)],
                        [
                          'Copy Commit Info',
                          () =>
                            copy([c.id, c.author, c.date, '', c.subject, c.body].join('\n').trim()),
                        ],
                      ])
                    }}
                  >
                    <span>
                      <b className="truncate">{c.author}</b>
                      <time>{c.date.slice(0, 10)}</time>
                      <code>{c.id.slice(0, 7)}</code>
                    </span>
                    <span className="truncate" title={c.subject}>
                      {c.subject}
                    </span>
                    <span>
                      <Status status={file.status} />
                      <small className="truncate">{file.path}</small>
                    </span>
                  </button>
                )
              })}
              {entries.length === 200 && <small>Latest 200 changes</small>}
            </div>
            {mode === 'History' ? (
              <Diff
                key={selected.index}
                file={selected.file}
                split={split}
                setSplit={setSplit}
                preview={preview}
                setPreview={setPreview}
                caption={commit.id.slice(0, 7)}
              />
            ) : (
              <div className="code scroll attribution" ref={source}>
                {selected.file.after === undefined ? (
                  <div className="empty">
                    Deleted in this revision{' '}
                    <Button onClick={() => pick(position + 1)}>View parent version</Button>
                  </div>
                ) : (
                  lines(selected.file.after).map((text, i) => {
                    const owner = selected.owners[i]
                    const origin = owner >= 0 ? target.revision(owner) : undefined
                    return (
                      <div className="line" key={i}>
                        {mode === 'Blame' &&
                          (origin ? (
                            <button
                              className="origin"
                              style={{
                                borderColor: 'hsl(' + owner * 57 + ' 58% 62%)',
                              }}
                              title={origin.date + ' · ' + origin.subject}
                              onClick={() => follow(owner)}
                              onContextMenu={(e) =>
                                menu(e, [
                                  ['Reveal in Forkette', () => reveal(owner)],
                                  ['Copy Commit SHA', () => copy(origin.id)],
                                  ['Copy Line', () => copy(text)],
                                ])
                              }
                            >
                              <code>{origin.id.slice(0, 7)}</code>
                              {origin.author}
                            </button>
                          ) : (
                            <span>Older</span>
                          ))}
                        <span className="gutter">{i + 1}</span>
                        <code>{sourceLine(file.path, text)}</code>
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="empty">No committed history for this path.</div>
      )}
    </div>
  )
}
