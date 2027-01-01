import { File, FileX, History } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import type { BlameLine, FileRevision as HistoryEntry, RevisionBlob } from '@repoperch/contracts'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { RemoteDiff } from '@/features/diff/RemoteDiff'
import { lines, sourceLine } from '@/features/diff/lines'
import { copy, useMenu } from '@/components/Menu'
import { EmptyState, ReadState } from '@/components/ReadState'
import { FileStatus } from '@/components/FileStatus'
import { TimelineHeader, type TimelineMode } from './TimelineChrome'
import type { FileRevision } from './types'
import type { Change, FilePin, LiveCheckout } from '@/data/model'
import { ApiError } from '@/data/live'
import { targetKey } from '@/data/queries'
import { saveFile } from '@/lib/save-file'

type TimelineProps = {
  target: LiveCheckout
  file: Change
  blame: boolean
  branch: string
  oid: string
  revision?: FileRevision
  reveal: (oid: string) => void
}
type Position = Omit<FilePin, 'generation'> & {
  displayPath: string
  line?: number
  scroll?: { top: number; left: number }
}

function nextPage<T extends { nextCursor: string | null }>(
  page: T,
  _pages: T[],
  _param: string | undefined,
  params: (string | undefined)[],
) {
  if (!page.nextCursor || params.includes(page.nextCursor)) return undefined
  return page.nextCursor
}

export function LiveTimeline(
  props: Omit<TimelineProps, 'reveal'> & { reveal: (oid: string, generation: string) => void },
) {
  const { target, file, revision, oid, blame, branch } = props
  // The graph can intentionally be behind HEAD while the reviewer reads older commits.
  const traversal = useQuery({
    queryKey: [...targetKey(target), 'file-history-head', oid],
    queryFn: ({ signal }) => target.history(null, signal),
    enabled: !revision,
  })
  const generation = revision?.generation ?? traversal.data?.generation
  const previous = !revision && file.status === 'R' && file.remote?.previousPathId
  const pathId = revision?.pathId ?? (previous || file.remote?.pathId)
  const displayPath = (previous && file.remote?.previousPath) || file.path
  if (generation && pathId) {
    return (
      <Timeline
        {...props}
        reveal={(origin) => props.reveal(origin, generation)}
        pin={{ oid, generation, pathId }}
        start={{ oid, pathId, displayPath }}
      />
    )
  }
  return (
    <div className="timeline">
      <TimelineHeader
        mode={blame ? 'Blame' : 'History'}
        setMode={() => {}}
        path={displayPath}
        branch={branch}
      />
      {generation ? (
        <EmptyState icon={History}>This version has no file history.</EmptyState>
      ) : (
        <ReadState result={traversal} label="pinned revision" />
      )}
    </div>
  )
}

const statuses: Record<HistoryEntry['kind'], string> = {
  add: 'A',
  modify: 'M',
  delete: 'D',
  rename: 'R',
  copy: 'C',
  type: 'T',
  conflict: '!',
  untracked: '?',
}
const blobLabels: Partial<Record<RevisionBlob['kind'], string>> = {
  binary: 'Binary file',
  large: 'File too large to display',
  symlink: 'Symbolic link',
  submodule: 'Submodule',
  lfs: 'Git LFS pointer',
}

function Timeline({
  target,
  file,
  branch,
  blame,
  revision,
  reveal,
  pin,
  start,
}: TimelineProps & { pin: FilePin; start: Position }) {
  const [mode, setMode] = useState<TimelineMode>(blame ? 'Blame' : 'History')
  const [selection, setSelection] = useState<Position>()
  const [split, setSplit] = useState(false)
  const [preview, setPreview] = useState(false)
  const [trail, setTrail] = useState<Position[]>([])
  const timeline = useRef<HTMLDivElement>(null)
  const feed = useRef<HTMLDivElement>(null)
  const source = useRef<HTMLDivElement>(null)
  const menu = useMenu()
  const history = useInfiniteQuery({
    queryKey: [...targetKey(target), 'file-history', pin],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => target.fileHistory({ ...pin, cursor: pageParam }, signal),
    getNextPageParam: nextPage,
  })
  const entries = history.data?.pages.flatMap((page) => page.items) ?? []
  const needsMatch = history.data?.pages.at(-1)?.items.length === 0 && history.hasNextPage
  useEffect(() => {
    if (needsMatch && !history.isFetching && !history.isError) void history.fetchNextPage()
  }, [needsMatch, history.isFetching, history.isError, history.fetchNextPage])
  const parent = (position: Position, entry?: HistoryEntry): Position | undefined => {
    const oid = (position.oid === start.oid && revision?.parent) || entry?.parentOid
    if (!oid) return undefined
    return {
      oid,
      pathId: entry?.previousPathId ?? position.pathId,
      displayPath: entry?.previousPath ?? position.displayPath,
    }
  }
  const openedParent = blame && file.status === 'D' ? parent(start) : undefined
  const position = selection ?? (mode === 'History' ? entries[0] : openedParent) ?? start
  const selected = entries.findIndex(
    (entry) => position.oid === entry.oid && position.pathId === entry.pathId,
  )
  const entry = entries[selected]
  const deletion =
    entry?.kind === 'delete' || (position.oid === start.oid && file.status === 'D' && !!revision)
  const deletedParent = deletion ? parent(position, entry) : undefined
  const dates = entries.map((entry) => Date.parse(entry.authoredAt))
  const first = Math.min(...dates)
  const last = Math.max(...dates)

  function pick(index: number, focus = false) {
    const revision = entries[index]
    if (!revision) return
    setSelection({ oid: revision.oid, pathId: revision.pathId, displayPath: revision.displayPath })
    const row = feed.current?.children[index]
    row?.scrollIntoView({ block: 'nearest' })
    if (focus && row instanceof HTMLElement) row.focus({ preventScroll: true })
  }
  function follow(origin: BlameLine) {
    const scrolling = source.current
    setTrail((trail) => [
      ...trail,
      {
        ...position,
        line: origin.line,
        scroll: { top: scrolling?.scrollTop ?? 0, left: scrolling?.scrollLeft ?? 0 },
      },
    ])
    setSelection({
      oid: origin.oid,
      pathId: origin.pathId,
      displayPath: origin.displayPath,
      line: origin.originalLine,
    })
    timeline.current?.focus({ preventScroll: true })
  }
  function back() {
    const previous = trail.at(-1)
    if (!previous) return
    setTrail((trail) => trail.slice(0, -1))
    setSelection(previous)
    setMode('Blame')
    timeline.current?.focus({ preventScroll: true })
  }

  return (
    <div
      className="timeline"
      ref={timeline}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement || preview) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          pick(selected < 0 ? 0 : selected + (event.key === 'ArrowUp' ? -1 : 1), true)
        }
        if (event.altKey && event.key === 'ArrowLeft') {
          event.preventDefault()
          back()
        }
      }}
    >
      <TimelineHeader
        mode={mode}
        setMode={setMode}
        path={position.displayPath}
        branch={branch}
        back={trail.length ? back : undefined}
      />
      <div className="time-strip">
        {entries.map((entry, index) => (
          <button
            key={entry.oid}
            title={entry.authoredAt + ' · ' + entry.subject}
            aria-pressed={index === selected}
            tabIndex={-1}
            style={{
              left:
                1 +
                98 *
                  (last > first
                    ? (dates[index] - first) / (last - first)
                    : (entries.length - 1 - index) / Math.max(1, entries.length - 1)) +
                '%',
            }}
            onClick={() => pick(index)}
          />
        ))}
      </div>
      <div className="time-labels">
        <span>{entries.at(-1)?.authoredAt.slice(0, 10)}</span>
        <Button onClick={() => reveal(position.oid)}>
          Reveal in RepoPerch · {position.oid.slice(0, 7)} ↗
        </Button>
        <span>{entries[0]?.authoredAt.slice(0, 10)}</span>
      </div>
      <div className="history-body">
        <div className="scroll revisions-feed" ref={feed} aria-label="File revisions">
          {entries.map((entry, index) => {
            const label = entry.previousPath
              ? entry.previousPath + ' → ' + entry.displayPath
              : entry.displayPath
            return (
              <Button
                key={entry.oid}
                className={index === selected ? 'chosen' : ''}
                aria-current={index === selected}
                onClick={() => pick(index)}
                onDoubleClick={() => reveal(entry.oid)}
                onContextMenu={(event) => {
                  pick(index)
                  menu(event, [
                    ['Reveal in RepoPerch', () => reveal(entry.oid)],
                    ['Open', () => setMode('File')],
                    null,
                    ['Copy Commit SHA', () => copy(entry.oid)],
                    [
                      'Copy Commit Info',
                      () =>
                        copy(
                          [entry.oid, entry.author, entry.authoredAt, '', entry.subject].join('\n'),
                        ),
                    ],
                  ])
                }}
              >
                <span>
                  <b className="truncate">{entry.author}</b>
                  <time>{entry.authoredAt.slice(0, 10)}</time>
                  <code>{entry.oid.slice(0, 7)}</code>
                </span>
                <span className="truncate" title={entry.subject}>
                  {entry.subject}
                </span>
                <span>
                  <FileStatus status={statuses[entry.kind]} />
                  <small className="truncate" title={label}>
                    {label}
                  </small>
                </span>
              </Button>
            )
          })}
          {(history.isError || !history.data || needsMatch) && (
            <ReadState
              result={history}
              label="file history"
              retry={history.isFetchNextPageError ? () => void history.fetchNextPage() : undefined}
            />
          )}
          {history.data?.pages.some((page) => page.incomplete) && (
            <p className="timeline-note">Earlier file history is unavailable.</p>
          )}
          {history.data && !history.isError && !needsMatch && !entries.length && (
            <EmptyState icon={History}>No committed history for this path.</EmptyState>
          )}
          {history.hasNextPage && !history.isError && !needsMatch && (
            <Button
              variant="secondary"
              aria-busy={history.isFetchingNextPage}
              disabled={history.isFetching}
              onClick={() => void history.fetchNextPage()}
            >
              Load more revisions
            </Button>
          )}
        </div>
        {mode === 'History' ? (
          entry?.change?.comparisonId ? (
            <RemoteDiff
              key={entry.oid}
              target={target}
              file={entry.change}
              side="File history"
              revision={entry.oid}
              snapshot={pin.generation}
              split={split}
              setSplit={setSplit}
              preview={preview}
              setPreview={setPreview}
            />
          ) : (
            <EmptyState icon={File}>
              {entry ? 'Diff unavailable for this revision.' : 'Select a revision to see its diff.'}
            </EmptyState>
          )
        ) : deletion ? (
          <EmptyState
            icon={FileX}
            actions={
              deletedParent && (
                <Button onClick={() => setSelection(deletedParent)}>View parent version</Button>
              )
            }
          >
            Deleted in this revision
          </EmptyState>
        ) : (
          <SourceReader
            key={JSON.stringify([mode, position.oid, position.pathId])}
            target={target}
            position={position}
            generation={pin.generation}
            mode={mode}
            source={source}
            follow={follow}
            reveal={reveal}
          />
        )}
      </div>
    </div>
  )
}

function SourceReader({
  target,
  position,
  generation,
  mode,
  source,
  follow,
  reveal,
}: {
  target: LiveCheckout
  position: Position
  generation: string
  mode: Exclude<TimelineMode, 'History'>
  source: RefObject<HTMLDivElement | null>
  follow: (origin: BlameLine) => void
  reveal: (oid: string) => void
}) {
  const pin = { generation, oid: position.oid, pathId: position.pathId }
  const blob = useQuery({
    queryKey: [...targetKey(target), 'blob', pin],
    queryFn: ({ signal }) => target.blob(pin, signal),
    enabled: mode === 'File',
  })
  const blame = useInfiniteQuery({
    queryKey: [...targetKey(target), 'blame', pin],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => target.blame({ ...pin, cursor: pageParam }, signal),
    getNextPageParam: nextPage,
    enabled: mode === 'Blame',
  })
  const result = mode === 'File' ? blob : blame
  const attributions =
    mode === 'Blame' ? blame.data?.pages.flatMap((page) => page.items) : undefined
  const snapshot = mode === 'File' ? blob.data : undefined
  const content = lines(snapshot?.text ?? undefined)
  const lastLine = attributions?.at(-1)?.line ?? content.length
  const canFetchMore = mode === 'Blame' && blame.hasNextPage
  const [lineInput, setLineInput] = useState('')
  const [pending, setPending] = useState<Pick<Position, 'line' | 'scroll'>>()
  const [highlight, setHighlight] = useState<number>()
  const [lineError, setLineError] = useState(false)
  const menu = useMenu()

  useLayoutEffect(() => {
    source.current?.scrollTo(0, 0)
    setLineInput(position.line ? String(position.line) : '')
    setPending(position.line ? { line: position.line, scroll: position.scroll } : undefined)
    setHighlight(undefined)
    setLineError(false)
  }, [position.oid, position.pathId, position.line, position.scroll, mode, source])

  useLayoutEffect(() => {
    if (!pending?.line || !result.data) return
    if (pending.line <= lastLine) {
      const row = source.current?.querySelector(`[data-line="${pending.line}"]`)
      if (pending.scroll) source.current?.scrollTo(pending.scroll.left, pending.scroll.top)
      else row?.scrollIntoView({ block: 'center', inline: 'nearest' })
      setHighlight(pending.line)
      setPending(undefined)
    } else if (!canFetchMore) {
      setLineError(true)
      setPending(undefined)
    }
  }, [pending, lastLine, canFetchMore, result.data, source])

  useEffect(() => {
    if (
      pending?.line &&
      pending.line > lastLine &&
      canFetchMore &&
      !blame.isFetching &&
      !blame.isError
    )
      void blame.fetchNextPage()
  }, [pending, lastLine, canFetchMore, blame.isFetching, blame.isError, blame.fetchNextPage])

  const missing = result.error instanceof ApiError && result.error.code === 'PATH_MISSING'
  const label = snapshot && blobLabels[snapshot.kind]
  return (
    <div className="timeline-reader">
      <div className="timeline-reader-tools">
        <code>{position.oid.slice(0, 7)}</code>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const line = Number(lineInput)
            if (Number.isSafeInteger(line) && line > 0) {
              setPending({ line })
              setLineError(false)
            }
          }}
        >
          <Input
            disabled={!lastLine}
            aria-label="Line number"
            type="number"
            min="1"
            value={lineInput}
            onChange={(event) => setLineInput(event.target.value)}
          />
          <Button disabled={!lastLine} type="submit">
            Go to line
          </Button>
        </form>
        {snapshot?.text != null && (
          <Button
            onClick={() =>
              saveFile({ path: position.displayPath, status: '', after: snapshot.text ?? '' })
            }
          >
            Save as…
          </Button>
        )}
      </div>
      <div className="timeline-status">
        {lineError && (
          <p className="timeline-note" role="status">
            Line is outside this file.
          </p>
        )}
        {missing ? (
          <p className="timeline-note" role="status">
            Path is absent at this revision.
          </p>
        ) : (
          (!result.data || result.isError) && (
            <ReadState
              result={result}
              label={mode === 'Blame' ? 'line attribution' : 'file'}
              retry={blame.isFetchNextPageError ? () => void blame.fetchNextPage() : undefined}
            />
          )
        )}
      </div>
      {label && (
        <div className="diff-info">
          {label}
          {snapshot.bytes === null ? (
            <code>{snapshot.oid}</code>
          ) : (
            ' · ' + snapshot.bytes.toLocaleString() + ' bytes'
          )}
        </div>
      )}
      <div
        className="code scroll attribution"
        ref={source}
        aria-label={mode === 'Blame' ? 'Attributed source' : 'Revision source'}
      >
        {result.data && !lastLine && snapshot?.text !== null ? (
          <EmptyState icon={File}>Empty file</EmptyState>
        ) : attributions ? (
          attributions.map((origin) => (
            <div
              className="line"
              key={origin.line}
              data-line={origin.line}
              data-highlighted={highlight === origin.line || undefined}
            >
              <Button
                className="origin"
                style={{
                  borderColor: 'hsl(' + (parseInt(origin.oid.slice(0, 4), 16) % 360) + ' 58% 62%)',
                }}
                aria-label={
                  'Line ' +
                  origin.line +
                  ' attributed to ' +
                  origin.author +
                  ' at ' +
                  origin.oid.slice(0, 7)
                }
                title={[
                  origin.authoredAt,
                  origin.subject,
                  origin.displayPath + ':' + origin.originalLine,
                  origin.boundary ? 'History boundary' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onClick={() => follow(origin)}
                onContextMenu={(event) =>
                  menu(event, [
                    ['Reveal in RepoPerch', () => reveal(origin.oid)],
                    ['Copy Commit SHA', () => copy(origin.oid)],
                    ['Copy Line', () => copy(origin.text)],
                  ])
                }
              >
                <code>{origin.oid.slice(0, 7)}</code>
                <span className="truncate">{origin.author}</span>
              </Button>
              <span className="gutter">{origin.line}</span>
              <code>{sourceLine(position.displayPath, origin.text)}</code>
            </div>
          ))
        ) : (
          content.map((text, index) => (
            <div
              className="line"
              key={index}
              data-line={index + 1}
              data-highlighted={highlight === index + 1 || undefined}
            >
              <span className="gutter">{index + 1}</span>
              <code>{sourceLine(position.displayPath, text)}</code>
            </div>
          ))
        )}
        {canFetchMore && !blame.isError && (
          <Button
            aria-busy={blame.isFetchingNextPage}
            disabled={blame.isFetching}
            onClick={() => void blame.fetchNextPage()}
          >
            Load more lines
          </Button>
        )}
      </div>
    </div>
  )
}
