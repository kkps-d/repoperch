import { FileX, History } from 'lucide-react'
import { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { saveFile } from '@/lib/save-file'
import { useQuery } from '@tanstack/react-query'
import { timelineQuery } from '@/data/queries'
import { EmptyState, ReadState } from '@/components/ReadState'
import type { Change, Checkout, Entry } from '@/data/model'
import { useMenu, copy } from '@/components/Menu'
import { Diff } from '@/features/diff/Diff'
import { lines, sourceLine } from '@/features/diff/lines'
import { FileStatus } from '@/components/FileStatus'
import { TimelineHeader, type TimelineMode } from './TimelineChrome'

type HistoryProps = {
  target: Checkout
  start: number
  file: Change
  blame: boolean
  reveal: (index: number) => void
}

export function Timeline(props: HistoryProps) {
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
  const [mode, setMode] = useState<TimelineMode>(blame ? 'Blame' : 'History')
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
      <TimelineHeader
        mode={mode}
        setMode={setMode}
        path={file.path}
        branch={target.branch}
        back={trail.length ? back : undefined}
      />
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
              Reveal in RepoPerch · {commit.id.slice(0, 7)} ↗
            </Button>
            <span>{target.revision(entries[0].index).date.slice(0, 10)}</span>
          </div>
          <div className="history-body">
            <div className="scroll revisions-feed" ref={feed}>
              {entries.map(({ index, file }, i) => {
                const c = target.revision(index)
                return (
                  <Button
                    key={index}
                    className={position === i ? 'chosen' : ''}
                    aria-current={position === i}
                    onClick={() => pick(i)}
                    onDoubleClick={() => reveal(index)}
                    onContextMenu={(e) => {
                      pick(i)
                      menu(e, [
                        ['Reveal in RepoPerch', () => reveal(index)],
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
                      <FileStatus status={file.status} />
                      <small className="truncate">{file.path}</small>
                    </span>
                  </Button>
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
                  <EmptyState
                    icon={FileX}
                    actions={
                      <Button onClick={() => pick(position + 1)}>View parent version</Button>
                    }
                  >
                    Deleted in this revision
                  </EmptyState>
                ) : (
                  lines(selected.file.after).map((text, i) => {
                    const owner = selected.owners[i]
                    const origin = owner >= 0 ? target.revision(owner) : undefined
                    return (
                      <div className="line" key={i}>
                        {mode === 'Blame' &&
                          (origin ? (
                            <Button
                              className="origin"
                              style={{
                                borderColor: 'hsl(' + owner * 57 + ' 58% 62%)',
                              }}
                              title={origin.date + ' · ' + origin.subject}
                              onClick={() => follow(owner)}
                              onContextMenu={(e) =>
                                menu(e, [
                                  ['Reveal in RepoPerch', () => reveal(owner)],
                                  ['Copy Commit SHA', () => copy(origin.id)],
                                  ['Copy Line', () => copy(text)],
                                ])
                              }
                            >
                              <code>{origin.id.slice(0, 7)}</code>
                              {origin.author}
                            </Button>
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
        <EmptyState icon={History}>No committed history for this path.</EmptyState>
      )}
    </div>
  )
}
