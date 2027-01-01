import { File, FolderOpen } from 'lucide-react'
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { RevisionBlob, TreeEntry } from '@repoperch/contracts'
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Action, Divider, Icon } from '@/components/controls'
import { FileIcon } from '@/components/FileIcon'
import { copy, useMenu } from '@/components/Menu'
import { EmptyState, PendingState, ReadError, ReadState } from '@/components/ReadState'
import { InspectFile } from '@/features/file-history/FileTools'
import { ApiError } from '@/data/live'
import { targetKey } from '@/data/queries'
import type { LiveCheckout } from '@/data/model'
import { saveFile } from '@/lib/save-file'

type Snapshot = {
  target: LiveCheckout
  generation: string
  oid: string
  renewal: number
  restart: () => void
}

type Selection = Pick<TreeEntry, 'pathId' | 'displayPath' | 'directoryPathIds'>
type Location = 'found' | 'missing' | 'loading' | 'blocked'

function directoryQuery(snapshot: Snapshot, pathId?: string) {
  const { target, generation, oid, renewal } = snapshot
  return infiniteQueryOptions({
    queryKey: [...targetKey(target), 'tree', generation, oid, renewal, pathId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      target.tree({ generation, oid, pathId, cursor: pageParam }, signal),
    getNextPageParam: (page, _pages, _param, params) =>
      page.nextCursor && !params.includes(page.nextCursor) ? page.nextCursor : undefined,
  })
}

function blobQuery(snapshot: Snapshot, pathId: string) {
  const { target, generation, oid, renewal } = snapshot
  return queryOptions({
    queryKey: [...targetKey(target), 'tree-blob', generation, oid, renewal, pathId],
    queryFn: ({ signal }) => target.blob({ generation, oid, pathId }, signal),
  })
}

function expired(error: unknown) {
  return error instanceof ApiError && error.code === 'CURSOR_EXPIRED'
}

function fullPath(root: string, path: string) {
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(root)
  const separator = windows ? '\\' : '/'
  return (
    root.replace(windows ? /[\\/]$/ : /\/$/, '') +
    separator +
    (windows ? path.replaceAll('/', '\\') : path)
  )
}

function saveSnapshot(blob: RevisionBlob) {
  if (blob.text !== null) saveFile({ path: blob.displayPath, after: blob.text, status: '' })
}

function Directory({
  snapshot,
  pathId,
  depth,
  selection,
  choose,
  open,
  toggle,
  locate,
  searching,
}: {
  snapshot: Snapshot
  pathId?: string
  depth: number
  selection?: Selection
  choose: (entry: Selection, show: boolean) => void
  open: (pathId: string) => boolean
  toggle: (pathId: string) => void
  locate: (location: Location) => void
  searching: boolean
}) {
  const result = useInfiniteQuery(directoryQuery(snapshot, pathId))
  const entries = result.data?.pages.flatMap((page) => page.items) ?? []
  const ancestors = selection?.directoryPathIds ?? []
  // Reveal a selected file by following only its ancestors, including across page boundaries.
  const desired =
    selection && (depth === 0 || ancestors[depth - 1] === pathId)
      ? (ancestors[depth] ?? selection.pathId)
      : undefined
  const match = desired && entries.find((entry) => entry.pathId === desired)
  const expectedDirectory = depth < ancestors.length
  const { fetchNextPage, hasNextPage, isFetching, isError, isSuccess } = result
  useEffect(() => {
    if (!desired) return
    if (match) {
      if ((match.kind === 'tree') !== expectedDirectory) locate('missing')
      else if (!expectedDirectory) locate('found')
    } else if (isError) locate('blocked')
    else if (isSuccess && !hasNextPage) locate('missing')
    else {
      locate('loading')
      if (hasNextPage && !isFetching) void fetchNextPage()
    }
  }, [
    desired,
    match,
    expectedDirectory,
    hasNextPage,
    isFetching,
    isError,
    isSuccess,
    fetchNextPage,
    locate,
  ])
  return (
    <>
      {entries.map((entry) => (
        <TreeRow
          key={`${snapshot.generation}:${snapshot.oid}:${snapshot.renewal}:${entry.pathId}`}
          snapshot={snapshot}
          entry={entry}
          depth={depth}
          selection={selection}
          choose={choose}
          open={open}
          toggle={toggle}
          locate={locate}
          searching={searching}
        />
      ))}
      {!result.data && !isError && (
        <div className="tree-loading">
          <PendingState inline>{depth ? 'Loading directory…' : 'Loading file tree…'}</PendingState>
        </div>
      )}
      {isError && (
        <div className="tree-error">
          <ReadState
            result={result}
            label={depth ? 'directory' : 'file tree'}
            retry={
              expired(result.error)
                ? snapshot.restart
                : result.isFetchNextPageError
                  ? () => void fetchNextPage()
                  : undefined
            }
          />
        </div>
      )}
      {!entries.length && result.isSuccess && <EmptyState icon={FolderOpen}>No files</EmptyState>}
      {hasNextPage && !isError && (
        <Button
          className="revision-tree-more"
          style={{ marginInlineStart: 8 + depth * 14 }}
          onClick={() => void fetchNextPage()}
          disabled={isFetching}
          aria-busy={isFetching}
        >
          Load more
        </Button>
      )}
    </>
  )
}

function TreeRow({
  entry,
  snapshot,
  depth,
  selection,
  choose,
  open,
  toggle,
  locate,
  searching,
}: Omit<Parameters<typeof Directory>[0], 'pathId'> & { entry: TreeEntry }) {
  const { oid, target, generation } = snapshot
  const menu = useMenu()
  const inspect = useContext(InspectFile)
  const client = useQueryClient()
  const row = useRef<HTMLButtonElement>(null)
  const directory = entry.kind === 'tree'
  const expanded = directory && open(entry.pathId)
  const needed = searching && directory && entry.pathId === selection?.directoryPathIds[depth]
  const current = !directory && entry.pathId === selection?.pathId
  const activate = () => (directory ? toggle(entry.pathId) : choose(entry, true))
  const request = { oid, generation, pathId: entry.pathId }
  useLayoutEffect(() => {
    if (current) row.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  return (
    <>
      <button
        ref={row}
        data-tree-entry={entry.pathId}
        data-tree-parent={entry.directoryPathIds.at(-1)}
        type="button"
        className={directory ? 'folder' : 'file-row' + (current ? ' chosen' : '')}
        style={{ paddingLeft: (directory ? 6 : 29) + depth * 14 }}
        title={entry.displayPath}
        aria-current={current || undefined}
        aria-expanded={directory ? expanded : undefined}
        onClick={activate}
        onContextMenu={(event) => {
          if (!directory && !current) choose(entry, false)
          const blob = client.getQueryData(blobQuery(snapshot, entry.pathId).queryKey)
          const file = { path: entry.displayPath, status: '' }
          menu(event, [
            [directory ? (expanded ? 'Collapse' : 'Expand') : 'Open', activate],
            !!inspect &&
              (!blob || blob.kind === 'text') &&
              entry.kind === 'file' && ['Blame/Timeline…', () => inspect(file, true, request)],
            !!inspect && entry.kind === 'file' && ['History…', () => inspect(file, false, request)],
            null,
            !!blob && blob.text !== null && ['Save as…', () => saveSnapshot(blob)],
            ['Copy Path', () => copy(entry.displayPath)],
            ['Copy Full Path', () => copy(fullPath(target.path, entry.displayPath))],
          ])
        }}
      >
        {directory && <Icon name={expanded ? 'down' : 'right'} />}
        <FileIcon path={entry.displayPath} folder={directory} expanded={expanded} />
        <span className="truncate">{entry.name}</span>
      </button>
      {(expanded || needed) && (
        <div hidden={!expanded}>
          <Directory
            snapshot={snapshot}
            pathId={entry.pathId}
            depth={depth + 1}
            selection={selection}
            choose={choose}
            open={open}
            toggle={toggle}
            locate={locate}
            searching={searching}
          />
        </div>
      )}
    </>
  )
}

const blobLabels: Partial<Record<RevisionBlob['kind'], string>> = {
  binary: 'Binary file',
  large: 'File exceeds the preview size limit',
  submodule: 'Submodule · Git commit',
  symlink: 'Symbolic link target',
  lfs: 'Git LFS pointer',
}

function BlobViewer({
  snapshot,
  selection,
  location,
}: {
  snapshot: Snapshot
  selection: Selection
  location: Location
}) {
  const result = useQuery({
    ...blobQuery(snapshot, selection.pathId),
    enabled: location === 'found',
  })
  const blob = location === 'found' ? result.data : undefined
  const path = blob?.displayPath ?? selection.displayPath
  const missing = result.error instanceof ApiError && result.error.code === 'PATH_MISSING'
  const text = blob?.text?.replace(/\r?\n$/, '')
  return (
    <section className="diff" aria-label="Snapshot file">
      <div className="diff-head">
        <FileIcon path={path} />
        <strong className="truncate" title={path}>
          {path}
        </strong>
        <div className="actions">
          {blob?.text != null && <Button onClick={() => saveSnapshot(blob)}>Save as…</Button>}
        </div>
      </div>
      {location === 'missing' ? (
        <EmptyState icon={File}>Path is absent at this revision</EmptyState>
      ) : location === 'loading' ? (
        <PendingState>Locating selected file…</PendingState>
      ) : location === 'blocked' ? (
        <ReadError>Could not locate this path</ReadError>
      ) : (
        (!blob || result.isError) && (
          <ReadState
            result={result}
            label="file contents"
            retry={expired(result.error) || missing ? snapshot.restart : undefined}
          />
        )
      )}
      {blob && (
        <>
          {blobLabels[blob.kind] && (
            <div className="diff-info revision-blob-info">
              {blobLabels[blob.kind]}
              {blob.bytes === null ? (
                <code>{blob.oid}</code>
              ) : (
                ' · ' + blob.bytes.toLocaleString() + ' bytes'
              )}
            </div>
          )}
          {blob.text === '' && <EmptyState icon={File}>Empty file</EmptyState>}
          {text !== undefined && blob.text !== '' && (
            <div
              key={snapshot.oid + ':' + selection.pathId}
              className="code scroll revision-source"
              tabIndex={0}
            >
              <pre className="revision-line-numbers" aria-hidden="true">
                {text
                  .split('\n')
                  .map((_, index) => index + 1)
                  .join('\n')}
              </pre>
              <pre>
                <code>{text}</code>
              </pre>
            </div>
          )}
        </>
      )}
    </section>
  )
}

export function RevisionTree({
  snapshot,
  selection,
  choose,
}: {
  snapshot: Snapshot
  selection?: Selection
  choose: (entry: Selection) => void
}) {
  const [overrides, setOverrides] = useState(new Map<string, boolean>())
  const [width, setWidth] = useState(0)
  const [space, setSpace] = useState(900)
  const [detail, setDetail] = useState(!!selection)
  const [located, setLocated] = useState<{ key: string; value: Location }>()
  const selectionKey = [
    snapshot.generation,
    snapshot.oid,
    snapshot.renewal,
    selection?.pathId,
  ].join(':')
  const location = located?.key === selectionKey ? located.value : 'loading'
  const locate = useCallback(
    (value: Location) => {
      setLocated((previous) =>
        previous?.key === selectionKey && previous.value === value
          ? previous
          : { key: selectionKey, value },
      )
    },
    [selectionKey],
  )
  const container = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const compact = space < 720
  const size = Math.min(Math.max(200, width || Math.round(space / 4)), 360, space - 440)
  const open = (pathId: string) =>
    overrides.get(pathId) ?? !!selection?.directoryPathIds.includes(pathId)
  const toggle = (pathId: string) => setOverrides(new Map(overrides).set(pathId, !open(pathId)))
  useLayoutEffect(() => {
    const node = container.current!
    const measure = () => setSpace(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="files revision-tree" ref={container}>
      <div
        className="file-list"
        style={{ width: compact ? '100%' : size }}
        hidden={compact && detail && !!selection}
      >
        <div className="section-title">
          <Icon name="tree" /> File Tree
        </div>
        <div
          className="scroll revision-tree-rows"
          ref={list}
          role="group"
          aria-label="Snapshot files"
          onKeyDown={(event) => {
            const current = event.target
            if (!(current instanceof HTMLButtonElement) || !current.dataset.treeEntry) return
            if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
              event.preventDefault()
              current.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                }),
              )
              return
            }
            if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
            const rows = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-tree-entry]'),
            ].filter((row) => !row.closest('[hidden]'))
            const index = rows.indexOf(current)
            let next: HTMLButtonElement | undefined
            switch (event.key) {
              case 'ArrowUp':
                next = rows[index - 1]
                break
              case 'ArrowDown':
                next = rows[index + 1]
                break
              case 'Home':
                next = rows[0]
                break
              case 'End':
                next = rows.at(-1)
                break
              case 'ArrowRight':
                if (current.getAttribute('aria-expanded') === 'false') current.click()
                else if (rows[index + 1]?.dataset.treeParent === current.dataset.treeEntry)
                  next = rows[index + 1]
                break
              case 'ArrowLeft':
                if (current.getAttribute('aria-expanded') === 'true') current.click()
                else next = rows.find((row) => row.dataset.treeEntry === current.dataset.treeParent)
                break
              default:
                return
            }
            event.preventDefault()
            next?.focus()
          }}
        >
          <Directory
            snapshot={snapshot}
            depth={0}
            selection={selection}
            choose={(entry, show) => {
              choose(entry)
              if (show) setDetail(true)
            }}
            open={open}
            toggle={toggle}
            locate={locate}
            searching={location === 'loading' || location === 'blocked'}
          />
        </div>
      </div>
      {!compact && (
        <Divider
          axis="x"
          size={size}
          min={200}
          max={Math.min(360, space - 440)}
          update={setWidth}
          reset={() => setWidth(0)}
        />
      )}
      {(!compact || (detail && selection)) && (
        <div className="file-detail">
          {compact && (
            <Action
              icon="left"
              label="Back to files"
              click={() => {
                setDetail(false)
                requestAnimationFrame(() => {
                  const row =
                    list.current?.querySelector<HTMLButtonElement>('[aria-current=true]') ??
                    list.current?.querySelector<HTMLButtonElement>('[data-tree-entry]')
                  row?.focus()
                })
              }}
            >
              Back to files
            </Action>
          )}
          {selection ? (
            <BlobViewer snapshot={snapshot} selection={selection} location={location} />
          ) : (
            <EmptyState icon={File}>No file selected</EmptyState>
          )}
        </div>
      )}
    </div>
  )
}
