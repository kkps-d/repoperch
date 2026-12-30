import { Button } from '@/components/ui/button'
import { AuthorAvatar, initials } from './AuthorAvatar'
import { highlight, type SearchHighlights } from './Search'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { NativeSelect } from '@/components/ui/native-select'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useInfiniteQuery, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { ArrowUpDown } from 'lucide-react'
import type {
  Commit,
  CommitDetail,
  GraphRow as ApiGraphRow,
  Status as ApiStatus,
} from '@forkette/contracts'
import {
  commitChangesQuery,
  commitQuery,
  compareQuery,
  compareWorkingQuery,
  inspectionQuery,
} from './data/queries'
import { ApiError, fileChange } from './data/live'
import { ReadState } from './ReadState'
import { RevisionTree } from './RevisionTree'
import { useContext, useEffect, useMemo } from 'react'
import { saveFile } from './saveFile'
import { Diff, RemoteDiff, lines, sourceLine } from './Diff'
import { InspectFile, Status, type FileRevision } from './Timeline'
import { FileIcon } from './FileIcon'
import { useMenu, copy } from './Menu'
import { useState, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { Action, Divider, Filter, Icon } from './controls'
import type { AnyCheckout, Change, Checkout, LiveCheckout } from './data/model'
import { inspectorTabs, swapComparison, type Page } from './workspace'
import './commit-files.css'
import './comparison.css'

export type Props = {
  state: Page
  update: (patch: Partial<Page>) => void
  target: AnyCheckout
  split: boolean
  setSplit: Dispatch<SetStateAction<boolean>>
  preview: boolean
  setPreview: Dispatch<SetStateAction<boolean>>
  diffScroll?: Map<string, { top: number; left: number }>
}
const endpoints: Record<string, string> = {
  Staged: 'HEAD → Index',
  Unstaged: 'Index → Working tree',
  Conflicts: 'Ours → Working tree',
}
type ViewMode = 'Tree' | 'List' | 'Combined List'
function FileRow({
  mode = 'List',
  depth = 0,
  root,
  reveal,
  selectRow,
  open,
  file,
  selected,
  choose,
  preview,
  expanded,
  revision,
}: {
  mode?: ViewMode
  depth?: number
  root: string
  reveal?: () => void
  open?: () => void
  selectRow?: () => void
  file: Change
  selected: boolean
  choose: () => void
  preview?: () => void
  expanded?: boolean
  revision?: FileRevision | ((file: Change) => FileRevision)
}) {
  const menu = useMenu()
  const inspect = useContext(InspectFile)
  const origin = typeof revision === 'function' ? revision(file) : revision
  return (
    <button
      onContextMenu={(event) => {
        if (!selected) selectRow?.()
        menu(event, [
          ['Open', open ?? choose],
          !!inspect &&
            file.status !== '?' && ['Blame/Timeline…', () => inspect(file, true, origin)],
          !!inspect && file.status !== '?' && ['History…', () => inspect(file, false, origin)],
          !!reveal && file.status !== 'D' && ['Show in File Tree', reveal],
          null,
          !file.remote && [
            file.status === 'D' ? 'Save Parent Version…' : 'Save as…',
            () => saveFile(file),
          ],
          ['Copy Path', () => copy(file.path)],
          ['Copy Full Path', () => copy(root + '/' + file.path)],
        ])
      }}
      className={'file-row ' + (selected ? 'chosen' : '')}
      style={mode === 'Tree' ? { paddingLeft: 22 + depth * 14 } : undefined}
      aria-current={selected || undefined}
      aria-expanded={expanded}
      onClick={choose}
      title={file.remote?.previousPath ? file.remote.previousPath + ' → ' + file.path : file.path}
      onKeyDown={(event) => {
        if (event.key === ' ' && preview) {
          event.preventDefault()
          if (open) open()
          else choose()
          preview()
        }
      }}
    >
      {expanded !== undefined && <Icon name={expanded ? 'down' : 'right'} />}
      {file.status && <Status status={file.status} />}
      <FileIcon path={file.path} />
      <span className="truncate">{mode === 'List' ? file.path : file.path.split('/').at(-1)}</span>
      {mode === 'Combined List' && (
        <span className="parent-path truncate">{file.path.split('/').slice(0, -1).join('/')}</span>
      )}
    </button>
  )
}
// Expanding the list should only request patches near the visible part of the inspector.
function InlineDiff({ children, preview }: { children: React.ReactNode; preview: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useLayoutEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: container.current!.closest('.commit-detail'),
      rootMargin: '240px 0px',
    })
    observer.observe(container.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={container} className="commit-inline-diff">
      {(visible || preview) && children}
    </div>
  )
}

type ParentChange = { file: Change; index: number }
type ParentChoice = Page['parent']

function parentSelection(parents: string[], value: ParentChoice) {
  if (parents.length < 2) return 0
  return typeof value === 'number' && value < parents.length ? value : 'all'
}

function parentIndices(parents: string[], value: ParentChoice) {
  return value === 'all' ? parents.map((_, index) => index) : [value]
}

function groupChanges(results: UseQueryResult<Change[]>[], indices: number[]) {
  if (results.length === 1) {
    return {
      files: results[0].data ?? [],
      variants: (file: Change) => [{ file, index: indices[0] }],
    }
  }
  const paths = new Map<string, ParentChange[]>()
  results.forEach((result, position) => {
    for (const file of result.data ?? []) {
      const key = file.remote?.pathId ?? file.path
      const changes = paths.get(key) ?? []
      changes.push({ file, index: indices[position] })
      paths.set(key, changes)
    }
  })
  const files = [...paths.values()].map((changes) => changes[0].file)
  const variants = (file: Change) => paths.get(file.remote?.pathId ?? file.path)!
  return { files, variants }
}

function ParentMenu({
  parents,
  value,
  choose,
  variants,
}: {
  parents: string[]
  value: ParentChoice
  choose: (parent: ParentChoice) => void
  variants?: ParentChange[]
}) {
  const label = (index: number) => 'Parent ' + (index + 1) + ' · ' + parents[index].slice(0, 12)
  const options = variants?.map(({ index }) => index) ?? parents.map((_, index) => index)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className="parent-menu"
          variant="outline"
          aria-label={variants ? 'File parent' : 'Parent'}
        >
          {value === 'all' ? 'All' : label(value)}
          <Icon name="down" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={String(value)}>
          {!variants && (
            <DropdownMenuRadioItem value="all" onSelect={() => choose('all')}>
              All
            </DropdownMenuRadioItem>
          )}
          {options.map((index) => (
            <DropdownMenuRadioItem key={index} value={String(index)} onSelect={() => choose(index)}>
              {label(index)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ParentPatch({
  parents,
  variants,
  showBasis,
  children,
}: {
  parents: string[]
  variants: ParentChange[]
  showBasis: boolean
  children: (file: Change, index: number) => React.ReactNode
}) {
  const [selected, setSelected] = useState(variants[0].index)
  const current = variants.find(({ index }) => index === selected) ?? variants[0]
  return (
    <>
      {variants.length > 1 ? (
        <div className="file-parent">
          <ParentMenu
            parents={parents}
            variants={variants}
            value={current.index}
            choose={(index) => {
              if (index !== 'all') setSelected(index)
            }}
          />
        </div>
      ) : showBasis ? (
        <div className="file-parent">Parent {current.index + 1}</div>
      ) : null}
      {children(current.file, current.index)}
    </>
  )
}

function CommitFiles({
  files,
  comparison,
  open,
  reveal,
  render,
  revision,
  ...props
}: Pick<Props, 'target' | 'preview' | 'setPreview'> & {
  files?: Change[]
  comparison?: React.ReactNode
  open: (file: Change) => void
  reveal?: (file: Change) => void
  render: (file: Change, preview: boolean, setPreview: Props['setPreview']) => React.ReactNode
  revision?: (file: Change) => FileRevision
}) {
  const [expanded, setExpanded] = useState(new Set<string>())
  const [active, setActive] = useState('')
  const visible = files?.slice(0, 100) ?? []
  const id = (file: Change) => file.remote?.pathId ?? file.path
  const all = visible.every((file) => expanded.has(id(file)))
  function show(file: Change) {
    setExpanded((current) => new Set(current).add(id(file)))
    setActive(id(file))
  }
  return (
    <div
      className="commit-files"
      onKeyDown={(event) => {
        if (!props.preview || event.target instanceof HTMLInputElement) return
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const index = visible.findIndex((file) => id(file) === active)
        const next = visible[index + (event.key === 'ArrowDown' ? 1 : -1)]
        if (next) show(next)
      }}
    >
      <div className="section-title">
        {files && (
          <span>
            {files.length} changed {files.length === 1 ? 'file' : 'files'}
          </span>
        )}
        {comparison}
        {files && visible.length > 1 && (
          <div className="commit-files-actions">
            {files.length > visible.length && (
              <Button onClick={() => open(files[0])}>View all changes</Button>
            )}
            <Button onClick={() => setExpanded(new Set(visible.map(id)))} disabled={all}>
              Expand All
            </Button>
            <Button onClick={() => setExpanded(new Set())} disabled={!expanded.size}>
              Collapse All
            </Button>
          </div>
        )}
      </div>
      {visible.map((file) => {
        const isOpen = expanded.has(id(file))
        const preview = props.preview && active === id(file)
        return (
          <div key={id(file)}>
            <div className="commit-file">
              <FileRow
                root={props.target.path}
                file={file}
                revision={revision}
                selected={false}
                expanded={isOpen}
                reveal={reveal && (() => reveal(file))}
                open={() => show(file)}
                choose={() => {
                  if (!isOpen) show(file)
                  else {
                    const next = new Set(expanded)
                    next.delete(id(file))
                    setExpanded(next)
                  }
                }}
                preview={() => props.setPreview(true)}
              />
              <Action
                icon="changes"
                label={'Open ' + file.path + ' in Changes'}
                click={() => open(file)}
              />
            </div>
            {isOpen && (
              <InlineDiff preview={preview}>
                {render(file, preview, (next) => {
                  setActive(id(file))
                  props.setPreview(next)
                })}
              </InlineDiff>
            )}
          </div>
        )
      })}
    </div>
  )
}

type FileEntry =
  { file: Change; depth: number } | { folder: string; depth: number; expanded: boolean }
function WindowedRows({
  entries,
  selected,
  children,
}: {
  entries: FileEntry[]
  selected?: Change
  children: (entry: FileEntry) => React.ReactNode
}) {
  const content = useRef<HTMLDivElement>(null)
  const list = useVirtualizer({
    count: entries.length,
    getScrollElement: () => content.current?.parentElement ?? null,
    estimateSize: () => 30,
    overscan: 12,
  })
  const position = entries.findIndex((e) => 'file' in e && e.file === selected)
  useLayoutEffect(() => {
    if (position >= 0) list.scrollToIndex(position, { align: 'auto' })
  }, [position, list])
  return (
    <div ref={content} style={{ position: 'relative', height: list.getTotalSize() }}>
      {list.getVirtualItems().map((item) => (
        <div key={item.key} style={{ position: 'absolute', top: item.start, width: '100%' }}>
          {children(entries[item.index])}
        </div>
      ))}
    </div>
  )
}
function EntryList(props: Parameters<typeof WindowedRows>[0]) {
  return props.entries.length > 150 ? (
    <WindowedRows {...props} />
  ) : (
    props.entries.map(props.children)
  )
}
const collator = new Intl.Collator(undefined, { numeric: true })
function fileEntries(
  files: Change[],
  mode: ViewMode,
  closed: Set<string>,
  section: string,
  searching: boolean,
) {
  const sorted = [...files].sort((a, b) => collator.compare(a.path, b.path))
  const entries: FileEntry[] = []
  function visit(items: Change[], depth: number) {
    const folders = new Map<string, Change[]>()
    const leaves: Change[] = []
    for (const file of items) {
      const parts = file.path.split('/')
      if (mode !== 'Tree' || parts.length === depth + 1) leaves.push(file)
      else {
        const path = parts.slice(0, depth + 1).join('/')
        if (!folders.has(path)) folders.set(path, [])
        folders.get(path)!.push(file)
      }
    }
    for (const [folder, children] of folders) {
      const expanded = searching || !closed.has(section + '/' + folder)
      entries.push({ folder, expanded, depth })
      if (expanded) visit(children, depth + 1)
    }
    for (const file of leaves) entries.push({ file, depth })
  }
  visit(sorted, 0)
  return entries
}

function Files({
  root,
  reveal,
  sections,
  chosen,
  choose,
  show,
  preview,
  children,
  review,
  revision,
  more,
}: {
  root: string
  reveal?: (file: Change) => void
  sections: Record<string, Change[]>
  chosen?: Change
  choose: (file: Change, side: string) => void
  show: () => void
  preview: boolean
  children: (file: Change, side: string) => React.ReactNode
  review?: boolean
  revision?: FileRevision | ((file: Change) => FileRevision)
  more?: React.ReactNode
}) {
  const [filter, setFilter] = useState('')
  const [folded, setFolded] = useState<string[]>([])
  const preference =
    'forkette.files.' + (review ? 'local' : 'File Tree' in sections ? 'snapshot' : 'changes')
  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(preference)
      if (saved === 'List' || saved === 'Combined List') return saved
    } catch {
      /* Storage can be disabled. */
    }
    return 'Tree'
  })
  function switchMode(next: ViewMode) {
    setMode(next)
    try {
      localStorage.setItem(preference, next)
    } catch {
      /* Keep the session preference. */
    }
  }
  const [closed, setClosed] = useState(new Set<string>())
  function toggleFolder(id: string) {
    const next = new Set(closed)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setClosed(next)
  }
  const [width, setWidth] = useState(0)
  const [height, setHeight] = useState(50)
  const [detail, setDetail] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState(900)
  const [listHeight, setListHeight] = useState(0)
  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    const measure = () => {
      setSpace(element.clientWidth)
      const filterHeight = element.querySelector('.file-filter')?.clientHeight ?? 54
      setListHeight(Math.max(1, element.clientHeight - filterHeight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const [hide, setHide] = useState(false)
  const compact = space < 720
  const names = Object.keys(sections)
  const groups = names.map((name) => {
    const visible = sections[name].filter(
      (file) =>
        (!hide || file.status !== '?') &&
        (file.path.toLowerCase().includes(filter.toLowerCase()) ||
          file.remote?.previousPath?.toLowerCase().includes(filter.toLowerCase())),
    )
    const entries = fileEntries(visible, mode, closed, name, !!filter)
    return { name, visible, entries, expanded: !folded.includes(name) }
  })
  const rows = groups.flatMap(({ name, entries, expanded }) =>
    expanded
      ? entries.flatMap((entry) => ('file' in entry ? [{ file: entry.file, name }] : []))
      : [],
  )
  const current = rows.find((row) => row.file === chosen) ?? rows[0]
  const snapshot = 'File Tree' in sections
  const menu = useMenu()
  const fileList = useRef<HTMLDivElement>(null)
  const wasPreview = useRef(false)
  useLayoutEffect(() => {
    if (wasPreview.current && !preview)
      fileList.current?.querySelector<HTMLButtonElement>('.file-row.chosen')?.focus()
    wasPreview.current = preview
  }, [preview])
  function move(event: React.KeyboardEvent) {
    if (event.target instanceof HTMLInputElement || !current) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (!preview && !(event.target instanceof HTMLElement && event.target.closest('.file-row')))
      return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next = rows[rows.indexOf(current) + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    choose(next.file, next.name)
    requestAnimationFrame(() => {
      const row = fileList.current?.querySelector<HTMLButtonElement>('.file-row.chosen')
      row?.scrollIntoView({ block: 'nearest' })
      if (!preview) row?.focus()
    })
  }
  const minWidth = review ? 240 : 200
  const size = Math.min(
    Math.max(minWidth, width || Math.round(space * (review ? 0.3 : 0.25))),
    review ? 420 : 360,
    space - 440,
  )
  const minHeight = Math.min(96, Math.floor(listHeight / 2))
  const upperHeight = Math.max(
    minHeight,
    Math.min(listHeight - minHeight, Math.round((height * listHeight) / 100)),
  )
  return (
    <div className="files" ref={container} onKeyDown={move}>
      {(!compact || !detail || !chosen) && (
        <div ref={fileList} className="file-list" style={{ width: compact ? '100%' : size }}>
          <div className="file-filter">
            <Filter value={filter} update={setFilter} placeholder="Filter files" />
            {!snapshot && (
              <Action
                icon="eye"
                label="Show diff side-by-side (Space)"
                disabled={!current}
                click={() => {
                  if (current) {
                    choose(current.file, current.name)
                    setDetail(true)
                    show()
                  }
                }}
              />
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button aria-label="File view options" title="File view options">
                  <Icon name={mode === 'Tree' ? 'tree' : 'list'} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={mode}>
                  {(['Tree', 'List', 'Combined List'] as const).map((value) => (
                    <DropdownMenuRadioItem
                      key={value}
                      value={value}
                      onSelect={() => switchMode(value)}
                    >
                      View as {value}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                {review && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem checked={hide} onCheckedChange={setHide}>
                      Hide Untracked Files
                    </DropdownMenuCheckboxItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            {hide && (
              <Action
                icon="filter"
                label="Show untracked files"
                active
                click={() => setHide(false)}
              />
            )}
          </div>
          {groups.map(({ name, visible, entries, expanded }, index) => {
            return (
              <div
                key={name}
                className="file-group"
                style={{
                  flex: expanded
                    ? names.length > 2
                      ? 1
                      : index === 0
                        ? upperHeight
                        : listHeight - upperHeight
                    : 'none',
                }}
              >
                <button
                  className="section-title"
                  aria-expanded={expanded}
                  onClick={() =>
                    setFolded(expanded ? [...folded, name] : folded.filter((item) => item !== name))
                  }
                >
                  <Icon name={expanded ? 'down' : 'right'} />
                  {name}
                  <Badge className="count">
                    {visible.length}
                    {filter || hide ? '/' + sections[name].length : ''}
                  </Badge>
                </button>
                {expanded && (
                  <div className={mode === 'Combined List' ? 'scroll combined' : 'scroll'}>
                    {mode === 'Combined List' && (
                      <div className="file-columns">
                        <span>Name</span>
                        <span>Location</span>
                      </div>
                    )}
                    <EntryList entries={entries} selected={current?.file}>
                      {(entry) => {
                        if ('folder' in entry) {
                          const { folder, expanded, depth } = entry
                          return (
                            <button
                              key={folder}
                              className="folder"
                              style={{ paddingLeft: 6 + depth * 14 }}
                              onContextMenu={(e) =>
                                menu(e, [
                                  [
                                    expanded ? 'Collapse' : 'Expand',
                                    () => toggleFolder(name + '/' + folder),
                                  ],
                                  null,
                                  ['Copy Path', () => copy(folder)],
                                  ['Copy Full Path', () => copy(root + '/' + folder)],
                                ])
                              }
                              aria-expanded={expanded}
                              disabled={!!filter}
                              onClick={() => toggleFolder(name + '/' + folder)}
                            >
                              <Icon name={expanded ? 'down' : 'right'} />
                              <FileIcon path={folder} folder expanded={expanded} />
                              <span className="truncate">{folder.split('/').at(-1)}</span>
                            </button>
                          )
                        }
                        const { file, depth } = entry
                        const path = file.remote?.pathId ?? file.path
                        const origin = typeof revision === 'function' ? revision(file) : revision
                        const key = origin
                          ? `${origin.generation}:${origin.oid}:${origin.parent}:${path}`
                          : path
                        return (
                          <FileRow
                            mode={mode}
                            depth={depth}
                            root={root}
                            revision={origin}
                            selectRow={() => choose(file, name)}
                            reveal={reveal ? () => reveal(file) : undefined}
                            key={key}
                            file={file}
                            selected={file === current?.file}
                            choose={() => {
                              choose(file, name)
                              setDetail(true)
                            }}
                            preview={snapshot ? undefined : show}
                          />
                        )
                      }}
                    </EntryList>
                    {!visible.length && (
                      <p className="empty">{filter || hide ? 'No matching files' : 'No changes'}</p>
                    )}
                    {more}
                  </div>
                )}
                {index === 0 && names.length === 2 && folded.length === 0 && (
                  <Divider
                    axis="y"
                    size={upperHeight}
                    min={minHeight}
                    max={listHeight - minHeight}
                    update={(value) => setHeight((100 * value) / listHeight)}
                    reset={() => setHeight(50)}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
      {!compact && (
        <Divider
          axis="x"
          size={size}
          min={review ? 240 : 200}
          max={Math.min(review ? 420 : 360, space - 440)}
          update={setWidth}
          reset={() => setWidth(0)}
        />
      )}
      {(!compact || detail) && (
        <div className="file-detail">
          {compact && (
            <Button onClick={() => setDetail(false)}>
              <Icon name="left" />
              Back to files
            </Button>
          )}
          {current ? (
            children(current.file, current.name)
          ) : (
            <div className="empty">
              {filter || hide ? (
                <Button
                  onClick={() => {
                    setFilter('')
                    setHide(false)
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                'No file selected'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
export function Review(
  props: Props & {
    files: Record<string, Change[]>
    snapshot?: string
    history: () => void
  },
) {
  const { files, state, update, history } = props
  const fileId = (file: Change) => file.remote?.pathId ?? file.path
  const selected = (file: Change) => fileId(file) === state.file
  const side = files[state.side]?.some(selected)
    ? state.side
    : (Object.keys(files).find((name) => files[name].some(selected)) ??
      Object.keys(files).find((name) => files[name].length) ??
      '')
  const chosen = files[side]?.find(selected) ?? files[side]?.[0]
  if (!chosen)
    return (
      <div className="empty">
        Working tree clean
        {!props.target.live && <Button onClick={history}>All Commits</Button>}
      </div>
    )
  return (
    <Files
      root={props.target.path}
      sections={files}
      chosen={chosen}
      review
      choose={(file, side) => update({ file: fileId(file), side })}
      preview={props.preview}
      show={() => props.setPreview(true)}
    >
      {(chosen, side) =>
        props.target.live && chosen.remote && props.snapshot ? (
          <RemoteDiff
            {...props}
            key={side + chosen.remote.pathId}
            target={props.target}
            file={chosen.remote}
            side={side}
            snapshot={props.snapshot}
          />
        ) : (
          <Diff
            {...props}
            key={side + chosen.path}
            file={chosen}
            caption={chosen.status === '?' ? 'Untracked' : endpoints[side]}
          />
        )
      }
    </Files>
  )
}

export function HistoryRefs({ refs, head }: { refs: string[]; head: ApiStatus['head'] }) {
  return refs.map((ref) => {
    const [, kind, name] = /^refs\/(heads|remotes|tags)\/(.*)$/.exec(ref) ?? []
    const group = kind === 'tags' ? 'Tags' : kind === 'remotes' ? 'Remotes' : 'Branches'
    const current =
      ref === 'HEAD' || (head.kind === 'branch' && ref === 'refs/heads/' + head.branch)
    return (
      <Badge className={'label ' + group + (current ? ' current' : '')} key={ref} title={ref}>
        <Icon name={kind === 'tags' ? 'tag' : kind === 'remotes' ? 'remote' : 'branch'} />
        {ref === 'HEAD' ? 'Detached HEAD' : (name ?? ref)}
      </Badge>
    )
  })
}

function gitTime(time: string, offset: number) {
  const local = new Date(Date.parse(time) + offset * 60_000).toISOString()
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0')
  return (
    local.slice(0, 19).replace('T', ' ') + ' ' + (offset < 0 ? '−' : '+') + hours + ':' + minutes
  )
}

function ComparisonCommit({
  side,
  oid,
  target,
  generation,
  renewal,
  row,
}: {
  side: 'From' | 'To'
  oid: string
  target: LiveCheckout
  generation: string
  renewal: number
  row?: Commit
}) {
  const detail = useQuery({
    ...commitQuery(target, generation, oid, renewal),
    enabled: !row,
  })
  const commit = detail.data ?? row
  return (
    <div className="comparison-commit" role="group" aria-label={side + ' commit'}>
      <span className="comparison-avatar" aria-hidden="true">
        {initials(commit?.author ?? '') || '·'}
      </span>
      <span className={'comparison-' + side.toLowerCase()}>{side}</span>
      <span className="truncate" title={commit?.author}>
        {commit?.author}
      </span>
      <code className={'comparison-' + side.toLowerCase() + '-id'} title={oid}>
        {oid.slice(0, 12)}
      </code>
      {commit && (
        <>
          <time dateTime={commit.authoredAt} title={commit.authoredAt}>
            {commit.authoredAt.slice(0, 16).replace('T', ' ')}
          </time>
          <strong className="comparison-subject truncate" title={commit.subject}>
            {commit.subject}
          </strong>
        </>
      )}
    </div>
  )
}

function LiveComparison({
  pair,
  target,
  generation,
  renewal,
  restart,
  rows,
  update,
  ...props
}: Omit<Props, 'target'> & {
  pair: NonNullable<Page['comparison']>
  target: LiveCheckout
  generation: string
  renewal: number
  restart: () => void
  rows: readonly Commit[]
}) {
  const result = useInfiniteQuery(compareQuery(target, generation, renewal, pair))
  const page = result.data?.pages[0]
  const mode = pair.mode ?? 'direct'
  const from = page?.from ?? pair.base
  const to = page?.to ?? pair.tip
  const files = useMemo(
    () => result.data?.pages.flatMap((page) => page.items.map(fileChange)) ?? [],
    [result.data],
  )
  const selected =
    files.find((file) => file.remote?.pathId === pair.pathId) ??
    files.find((file) => file.remote?.previousPathId && file.remote.previousPathId === pair.pathId)
  const chosen = selected ?? files[0]
  const seeking = !!pair.pathId && !selected && result.hasNextPage
  const { fetchNextPage, isFetching, isError } = result
  useEffect(() => {
    if (seeking && !isFetching && !isError) void fetchNextPage()
  }, [seeking, isFetching, isError, fetchNextPage])
  const expired = result.error instanceof ApiError && result.error.code === 'CURSOR_EXPIRED'
  const pagination = result.hasNextPage && !result.isFetchNextPageError && (
    <div className="comparison-more">
      <Button disabled={result.isFetching} onClick={() => void fetchNextPage()}>
        {result.isFetchingNextPage ? 'Loading more files…' : 'Load more files'}
      </Button>
    </div>
  )
  const endpointProps = { target, generation, renewal }
  return (
    <>
      <div className="comparison-header">
        <div className="comparison-endpoints">
          <ComparisonCommit
            {...endpointProps}
            side="From"
            oid={from}
            row={rows.find((row) => row.oid === from)}
          />
          <ComparisonCommit
            {...endpointProps}
            side="To"
            oid={to}
            row={rows.find((row) => row.oid === to)}
          />
        </div>
        <Button
          className="comparison-swap"
          aria-label="Swap"
          title="Swap comparison endpoints"
          disabled={!!pair.auto && !page}
          onClick={() => {
            update({
              comparison: swapComparison(
                { ...pair, pathId: pair.pathId ?? chosen?.remote?.pathId },
                page,
              ),
            })
            props.setPreview(false)
          }}
        >
          <ArrowUpDown aria-hidden="true" />
        </Button>
      </div>
      <div className="comparison-options">
        <NativeSelect
          aria-label="Comparison mode"
          value={mode}
          disabled={!!pair.auto && !page}
          onChange={(event) =>
            update({
              comparison: {
                ...pair,
                base: from,
                tip: to,
                auto: undefined,
                mode: event.target.value === 'merge-base' ? 'merge-base' : 'direct',
                mergeBase: undefined,
              },
            })
          }
        >
          <option value="direct">Direct comparison</option>
          <option value="merge-base">Merge-base review</option>
        </NativeSelect>
        {page && page.bases.length > 1 ? (
          <NativeSelect
            aria-label="Merge base"
            value={page.base ?? ''}
            onChange={(event) => update({ comparison: { ...pair, mergeBase: event.target.value } })}
          >
            <option value="" disabled>
              Choose a merge base
            </option>
            {page.bases.map((base) => (
              <option key={base} value={base}>
                {base}
              </option>
            ))}
          </NativeSelect>
        ) : (
          page?.base && (
            <span>
              Merge base <code title={page.base}>{page.base.slice(0, 12)}</code>
            </span>
          )
        )}
      </div>
      {(!page || result.isError) && (
        <ReadState
          result={result}
          label={result.isFetchNextPageError ? 'more comparison files' : 'comparison'}
          retry={
            expired ? restart : result.isFetchNextPageError ? () => void fetchNextPage() : undefined
          }
        />
      )}
      {page?.status === 'none' && (
        <div className="empty" role="status">
          No common history found.
        </div>
      )}
      {page?.status === 'shallow' && (
        <div className="empty" role="status">
          The shallow checkout has insufficient history to find a merge base.
        </div>
      )}
      {page?.status === 'multiple' && (
        <div className="empty" role="status">
          Multiple merge bases found. Choose a merge base to review changes.
        </div>
      )}
      {page?.status === 'ready' && (
        <Files
          root={target.path}
          sections={{ Changes: files }}
          chosen={chosen}
          revision={{ oid: to, parent: page.base ?? from, generation }}
          choose={(file) => update({ comparison: { ...pair, pathId: file.remote?.pathId } })}
          preview={props.preview}
          show={() => props.setPreview(true)}
          more={pagination}
        >
          {(file) =>
            seeking && !isError ? (
              <div className="empty" role="status">
                Locating selected file…
              </div>
            ) : (
              file.remote && (
                <RemoteDiff
                  {...props}
                  key={file.remote.comparisonId}
                  target={target}
                  file={file.remote}
                  side={mode === 'direct' ? 'Direct comparison' : 'Merge-base review'}
                  revision={[mode, from, to, page.base].join(':')}
                  snapshot={generation}
                  refreshComparison={restart}
                />
              )
            )
          }
        </Files>
      )}
    </>
  )
}

function LiveWorkingComparison({
  target,
  oid,
  row,
  generation,
  renewal,
  workingSnapshot,
  manualRefresh,
  restart,
  ...props
}: Omit<Props, 'target'> & {
  target: LiveCheckout
  oid: string
  row?: Commit
  generation: string
  renewal: number
  workingSnapshot?: string
  manualRefresh: number
  restart: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  const result = useInfiniteQuery({
    ...compareWorkingQuery(
      target,
      generation,
      oid,
      workingSnapshot,
      renewal,
      manualRefresh,
      attempt,
    ),
    placeholderData: (prior) => prior,
  })
  const page = result.data?.pages[0]
  const files = useMemo(
    () => result.data?.pages.flatMap((page) => page.items.map(fileChange)) ?? [],
    [result.data],
  )
  const pathId = props.state.compareLocalPath
  const selected =
    files.find((file) => file.remote?.pathId === pathId) ??
    files.find((file) => file.remote?.previousPathId && file.remote.previousPathId === pathId)
  const chosen = selected ?? files[0]
  const seeking = !!pathId && !selected && result.hasNextPage
  const { fetchNextPage, isFetching, isError, isPlaceholderData } = result
  useEffect(() => {
    if (seeking && !isFetching && !isError && !isPlaceholderData) void fetchNextPage()
  }, [seeking, isFetching, isError, isPlaceholderData, fetchNextPage])
  useEffect(() => {
    if (!selected && !seeking && chosen?.remote && !isPlaceholderData && !isFetching && !isError)
      props.update({ compareLocalPath: chosen.remote.pathId })
  }, [selected, seeking, chosen, isPlaceholderData, isFetching, isError])
  const reload = () => setAttempt((value) => value + 1)
  const expired = result.error instanceof ApiError && result.error.code === 'CURSOR_EXPIRED'
  const stale = result.error instanceof ApiError && result.error.code === 'SNAPSHOT_CHANGED'
  const retry =
    expired && !result.isFetchNextPageError ? restart : expired || stale ? reload : undefined
  const pagination = result.hasNextPage && !result.isFetchNextPageError && (
    <div className="comparison-more">
      <Button disabled={isFetching || seeking} onClick={() => void fetchNextPage()}>
        {result.isFetchingNextPage ? 'Loading more files…' : 'Load more files'}
      </Button>
    </div>
  )
  return (
    <>
      <div className="comparison-header">
        <div className="comparison-endpoints">
          <ComparisonCommit {...{ target, generation, renewal, oid, row }} side="From" />
          <div className="comparison-commit" role="group" aria-label="Local Changes">
            <span className="comparison-avatar" aria-hidden="true">
              <Icon name="changes" />
            </span>
            <span className="comparison-to">To</span>
            <strong className="comparison-local">Local Changes</strong>
          </div>
        </div>
        <Button disabled aria-label="Reverse Commits" title="Reverse Commits">
          <ArrowUpDown aria-hidden="true" />
        </Button>
        <Action
          icon="close"
          label="Close comparison"
          click={() => {
            props.setPreview(false)
            props.update({ compareLocal: false, compareLocalPath: undefined })
          }}
        />
      </div>
      {isPlaceholderData && <div role="status">Updating comparison…</div>}
      {(!page || isError) && (
        <ReadState
          result={result}
          label={result.isFetchNextPageError ? 'more comparison files' : 'working comparison'}
          retry={retry}
        />
      )}
      {page && (
        <Files
          root={target.path}
          sections={{ Changes: files }}
          chosen={chosen}
          choose={(file) => props.update({ compareLocalPath: file.remote?.pathId })}
          preview={props.preview}
          show={() => props.setPreview(true)}
          more={pagination}
        >
          {(file) =>
            seeking && !isError ? (
              <div className="empty" role="status">
                Locating selected file…
              </div>
            ) : (
              file.remote && (
                <RemoteDiff
                  {...props}
                  key={file.remote.pathId}
                  target={target}
                  file={file.remote}
                  side="Local Changes"
                  revision={oid}
                  snapshot={page.snapshot}
                  refreshComparison={reload}
                />
              )
            )
          }
        </Files>
      )}
    </>
  )
}

export function LiveInspector({
  avatarHash,
  search,
  target,
  oid,
  fallback,
  comparisonRows = [],
  detail,
  generation,
  renewal,
  workingSnapshot,
  manualRefresh,
  restart,
  head,
  follow,
  restoreScroll,
  back,
  ...props
}: Props & {
  target: LiveCheckout
  oid: string
  fallback?: ApiGraphRow
  avatarHash?: string
  comparisonRows?: readonly ApiGraphRow[]
  search?: SearchHighlights
  detail: UseQueryResult<CommitDetail>
  generation: string
  renewal: number
  workingSnapshot?: string
  manualRefresh: number
  restart: () => void
  head: ApiStatus['head']
  follow: (oid: string, inspectorTop: number) => void
  restoreScroll: number
  back?: () => void
}) {
  const { state, update } = props
  const commit = detail.data ?? fallback
  const showCommitter =
    detail.data &&
    (detail.data.author !== detail.data.committer ||
      detail.data.authoredAt !== detail.data.committedAt ||
      detail.data.authorOffsetMinutes !== detail.data.committerOffsetMinutes)
  const match = search?.matches.has(oid) ? search : undefined
  const messageQuery = match?.mode === 'message' ? match.query : undefined
  const message = detail.data?.message.trimEnd()
  const body =
    message === commit?.subject
      ? ''
      : message?.startsWith(commit?.subject + '\n')
        ? message.slice((commit?.subject ?? '').length).trimStart()
        : message
  const pair = target.compareEnabled && !state.stashOid ? state.comparison : undefined
  const count = target.compareEnabled && !state.stashOid ? (state.historySelection?.length ?? 0) : 0
  const local =
    target.compareWorkingEnabled && !target.bare && !state.stashOid && state.compareLocal
  const tab =
    local || pair || count > 2
      ? 'Changes'
      : state.tab === 'File Tree' && !target.filesEnabled
        ? 'Commit'
        : state.tab
  const parents = commit?.parents ?? []
  const parent = parentSelection(parents, state.parent)
  const indices = parentIndices(parents, parent)
  function revealPath(file: Change) {
    if (!target.filesEnabled || !file.remote) return
    update({
      tab: 'File Tree',
      collapsed: false,
      path: file.remote.pathId,
      treeDisplayPath: file.path,
      treeDirectoryPathIds: file.remote.directoryPathIds ?? [],
    })
  }
  const paths = useQueries({
    queries: indices.map((index) => ({
      ...commitChangesQuery(
        target,
        generation,
        oid,
        renewal,
        parents.length ? index + 1 : undefined,
      ),
      enabled: !!commit && !state.collapsed && tab !== 'File Tree' && !local && !pair && count <= 2,
    })),
  })
  const { files, variants } = groupChanges(paths, indices)
  const revision = (file: Change) => ({ oid, parent: parents[variants(file)[0].index], generation })
  const detailsScroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (detailsScroll.current) detailsScroll.current.scrollTop = restoreScroll
  }, [oid, tab, restoreScroll, !!commit])
  const chosen = files.find((file) => file.remote?.pathId === state.historyPath) ?? files[0]
  const retry = (error: Error | null) =>
    error instanceof ApiError && error.code === 'CURSOR_EXPIRED' ? restart : undefined
  const pending = paths.find((result) => !result.data)
  const failed = paths.filter((result) => result.isError)
  const notice = (failed.length ? failed : pending ? [pending] : []).map((result) => {
    const index = indices[paths.indexOf(result)]
    return (
      <ReadState
        key={index}
        result={result}
        label={parents.length > 1 ? 'files for parent ' + (index + 1) : 'changed files'}
        retry={retry(result.error)}
      />
    )
  })
  const comparison =
    parents.length > 1 ? (
      <ParentMenu
        parents={parents}
        value={parent}
        choose={(next) => update({ parent: next, historyPath: chosen?.remote?.pathId })}
      />
    ) : (
      <span>{parents[0] ? 'Parent 1 · ' + parents[0].slice(0, 12) : 'Empty tree'}</span>
    )
  function renderDiff(
    file: Change,
    inline = false,
    preview = props.preview,
    setPreview = props.setPreview,
  ) {
    return (
      <ParentPatch
        key={oid + ':' + file.remote?.pathId}
        parents={parents}
        variants={variants(file)}
        showBasis={inline && parent === 'all'}
      >
        {(change, index) =>
          change.remote && (
            <RemoteDiff
              {...props}
              key={change.remote.comparisonId}
              inline={inline}
              preview={preview}
              setPreview={setPreview}
              target={target}
              file={change.remote}
              side={parents.length ? 'Parent ' + (index + 1) : 'Empty tree'}
              revision={oid}
              snapshot={generation}
              refreshComparison={restart}
            />
          )
        }
      </ParentPatch>
    )
  }
  return (
    <section className={'inspector ' + (state.collapsed ? 'collapsed' : '')}>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = inspectorTabs.find((tab) => tab === value)
          if (next) update({ tab: next, collapsed: false })
        }}
      >
        <div className="tabs">
          {back && <Action icon="left" label="Back to previous commit" click={back} />}
          <TabsList aria-label="Commit inspector" className="h-full">
            {inspectorTabs
              .filter((name) => local || target.filesEnabled || name !== 'File Tree')
              .map((name) => {
                const disabled = count > 2 || (!!(local || pair) && name !== 'Changes')
                const title =
                  count > 2 ? 'Select two commits or a single commit' : 'Select a single commit'
                return (
                  <TabsTrigger
                    key={name}
                    value={name}
                    disabled={disabled}
                    title={disabled ? title : undefined}
                  >
                    {name}
                  </TabsTrigger>
                )
              })}
          </TabsList>
          <div className="actions">
            <Action
              icon={state.expanded ? 'collapse' : 'expand'}
              label={state.expanded ? 'Restore split' : 'Expand inspector'}
              click={() => update({ expanded: !state.expanded, collapsed: false })}
            />
            <Action
              icon={state.collapsed ? 'openBottom' : 'closeBottom'}
              label={state.collapsed ? 'Show details' : 'Collapse details'}
              click={() => update({ collapsed: !state.collapsed, expanded: false })}
            />
          </div>
        </div>
        <TabsContent value={tab} className="inspector-tab-content">
          {!state.collapsed &&
            (count > 2 ? (
              <div className="comparison-selection empty">
                <strong>Select two commits to see difference between them</strong>
                <span>{count} commits selected</span>
                <Button onClick={() => void copy(state.historySelection?.join('\n') ?? '')}>
                  Copy IDs
                </Button>
              </div>
            ) : pair ? (
              <LiveComparison
                {...props}
                key={[pair.base, pair.tip].sort().join(':')}
                update={update}
                target={target}
                pair={pair}
                generation={generation}
                renewal={renewal}
                restart={restart}
                rows={comparisonRows}
              />
            ) : local ? (
              <LiveWorkingComparison
                {...props}
                key={oid}
                {...{
                  target,
                  oid,
                  generation,
                  renewal,
                  restart,
                  workingSnapshot,
                  manualRefresh,
                }}
                row={commit}
              />
            ) : tab === 'File Tree' ? (
              <>
                <div className="revisions">
                  <div>
                    <code title={oid}>{oid.slice(0, 12)}</code>
                    <strong className="truncate" title={commit?.subject}>
                      {commit?.subject}
                    </strong>
                  </div>
                </div>
                <RevisionTree
                  snapshot={{ target, generation, oid, renewal, restart }}
                  selection={
                    state.path
                      ? {
                          pathId: state.path,
                          displayPath: state.treeDisplayPath ?? state.path,
                          directoryPathIds: state.treeDirectoryPathIds ?? [],
                        }
                      : undefined
                  }
                  choose={(entry) =>
                    update({
                      path: entry.pathId,
                      treeDisplayPath: entry.displayPath,
                      treeDirectoryPathIds: entry.directoryPathIds,
                    })
                  }
                />
              </>
            ) : !commit ? (
              <ReadState result={detail} label="commit" retry={retry(detail.error)} />
            ) : tab === 'Commit' ? (
              <div className="commit-detail scroll" ref={detailsScroll}>
                <div className="metadata live-metadata">
                  <span>Author</span>
                  <div className="commit-author">
                    <AuthorAvatar name={commit.author} hash={avatarHash} />
                    <span>
                      {highlight(commit.author, match?.mode === 'author' ? match.query : undefined)}{' '}
                      ·{' '}
                      {detail.data
                        ? gitTime(detail.data.authoredAt, detail.data.authorOffsetMinutes)
                        : commit.authoredAt}
                    </span>
                  </div>
                  {showCommitter && (
                    <>
                      <span>Committer</span>
                      <div>
                        {detail.data.committer} ·{' '}
                        {gitTime(detail.data.committedAt, detail.data.committerOffsetMinutes)}
                      </div>
                    </>
                  )}
                  <span>Commit</span>
                  <div className="live-commit-id">
                    <code>{highlight(commit.oid, messageQuery)}</code>
                    <Action icon="copy" label="Copy ID" click={() => copy(commit.oid)} />
                  </div>
                  <span>Parents</span>
                  <div>
                    {parents.map((id) => {
                      const boundary = fallback?.edges.some(
                        (edge) => edge.parent === id && edge.boundary,
                      )
                      return boundary ? (
                        <span key={id} title={id}>
                          {id.slice(0, 12)} (history boundary)
                        </span>
                      ) : (
                        <Button
                          key={id}
                          title={id}
                          onClick={() => follow(id, detailsScroll.current?.scrollTop ?? 0)}
                        >
                          <code>{id.slice(0, 12)}</code>
                        </Button>
                      )
                    })}
                    {!parents.length && 'Empty tree'}
                  </div>
                  {!!commit.refs.length && (
                    <>
                      <span>Refs</span>
                      <div>
                        <HistoryRefs refs={commit.refs} head={head} />
                      </div>
                    </>
                  )}
                </div>
                <h2>{highlight(commit.subject, messageQuery)}</h2>
                {detail.data ? (
                  body && <p>{highlight(body, messageQuery)}</p>
                ) : (
                  <ReadState result={detail} label="commit message" retry={retry(detail.error)} />
                )}
                <CommitFiles
                  {...props}
                  target={target}
                  key={generation + ':' + oid + ':' + renewal + ':' + parent}
                  files={pending ? undefined : files}
                  revision={revision}
                  reveal={target.filesEnabled ? revealPath : undefined}
                  comparison={comparison}
                  open={(file) => update({ historyPath: file.remote?.pathId, tab: 'Changes' })}
                  render={(file, preview, setPreview) =>
                    renderDiff(file, true, preview, setPreview)
                  }
                />
                {notice}
              </div>
            ) : (
              <>
                <div className="revisions">
                  <div>
                    <code>{oid.slice(0, 12)}</code>
                    <strong className="truncate" title={commit.subject}>
                      {commit.subject}
                    </strong>
                    {comparison}
                  </div>
                </div>
                {notice}
                {!pending && (
                  <Files
                    root={target.path}
                    sections={{ Changes: files }}
                    chosen={chosen}
                    revision={revision}
                    reveal={target.filesEnabled ? revealPath : undefined}
                    choose={(file) => update({ historyPath: file.remote?.pathId })}
                    preview={props.preview}
                    show={() => props.setPreview(true)}
                  >
                    {(file) => renderDiff(file)}
                  </Files>
                )}
              </>
            ))}
        </TabsContent>
      </Tabs>
    </section>
  )
}

export function Inspector(
  props: Props & {
    target: Checkout
    version: number
    working: Record<string, Change[]>
    select: (indices: number[]) => void
  },
) {
  const { state, update, target, select } = props
  const pair = state.selected.length === 2
  const [to, from] = state.selected
  const commit = useMemo(() => target.revision(to), [target, to])
  const parent = pair ? target.revision(from) : undefined
  const localComparison = state.compareLocal && !pair && state.tab === 'Changes'
  const snapshot = state.tab === 'File Tree'
  const count = state.selected.length
  const parents = commit.parents.map((index) => target.revision(index).id)
  const choice = parentSelection(parents, state.parent)
  const comparingParents = !pair && !snapshot && !localComparison
  const indices = comparingParents ? parentIndices(parents, choice) : [0]
  const results = useQueries({
    queries: indices.map((index) => ({
      ...inspectionQuery(
        target,
        {
          to,
          from: pair ? from : commit.parents[index],
          kind: snapshot ? 'tree' : localComparison ? 'working' : 'changes',
        },
        props.working,
        props.version,
      ),
      enabled: !state.collapsed && count <= 2,
    })),
  })
  const result = results.find((item) => item.isError) ?? results.find((item) => !item.data)
  const { files, variants } = groupChanges(results, indices)
  const chosen = files.find((file) => file.path === state.path) ?? files[0]
  const comparison = comparingParents && parents.length > 1 && (
    <ParentMenu
      parents={parents}
      value={choice}
      choose={(next) => update({ parent: next, path: chosen?.path ?? '' })}
    />
  )
  function renderDiff(file: Change, inline = false, preview = props.preview) {
    return (
      <ParentPatch
        key={commit.id + ':' + file.path}
        parents={parents}
        variants={variants(file)}
        showBasis={inline && choice === 'all'}
      >
        {(change, index) => (
          <Diff
            {...props}
            key={index}
            inline={inline}
            preview={preview}
            file={change}
            caption={
              localComparison
                ? 'Commit → Working tree'
                : pair
                  ? 'From → To'
                  : parents.length > 1
                    ? 'Parent ' + (index + 1) + ' → Commit'
                    : 'Parent → Commit'
            }
          />
        )}
      </ParentPatch>
    )
  }
  return (
    <section className={'inspector ' + (state.collapsed ? 'collapsed' : '')}>
      <Tabs
        value={state.tab}
        onValueChange={(tab) => {
          const next = inspectorTabs.find((name) => name === tab)
          if (next) update({ tab: next, compareLocal: false, collapsed: false })
        }}
      >
        <div className="tabs">
          <TabsList aria-label="Commit inspector" className="h-full">
            {inspectorTabs.map((name) => (
              <TabsTrigger key={name} value={name} disabled={count > 1 && name !== 'Changes'}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="actions">
            <Action
              icon={state.expanded ? 'collapse' : 'expand'}
              label={state.expanded ? 'Restore split' : 'Expand inspector'}
              click={() => update({ expanded: !state.expanded, collapsed: false })}
            />
            <Action
              icon={state.collapsed ? 'openBottom' : 'closeBottom'}
              label={state.collapsed ? 'Show details' : 'Collapse details'}
              click={() => update({ collapsed: !state.collapsed, expanded: false })}
            />
          </div>
        </div>
        <TabsContent value={state.tab} className="inspector-tab-content">
          {!state.collapsed &&
            (count > 2 ? (
              <div className="empty">
                {count} commits selected
                <Button
                  onClick={() =>
                    navigator.clipboard.writeText(
                      [...state.selected]
                        .sort((a, b) => a - b)
                        .map((index) => target.revision(index).id)
                        .join('\n'),
                    )
                  }
                >
                  Copy IDs
                </Button>
              </div>
            ) : result ? (
              <>
                {comparison}
                <ReadState result={result} label="commit files" />
              </>
            ) : state.tab === 'Commit' ? (
              <div className="commit-detail scroll">
                <div className="metadata">
                  <span>Author</span>
                  <div className="commit-author">
                    <AuthorAvatar name={commit.author} />
                    <strong>{commit.author}</strong>
                    <span>{commit.date} UTC</span>
                  </div>
                  <span>Commit</span>
                  <code>{commit.id}</code>
                  <Action
                    icon="copy"
                    label="Copy ID"
                    click={() => navigator.clipboard.writeText(commit.id)}
                  />
                  <span>Parents</span>
                  <div>
                    {commit.parents.map((index) => (
                      <Button
                        key={index}
                        title={target.revision(index).subject}
                        onClick={() => select([index])}
                      >
                        <code>{target.revision(index).id.slice(0, 7)}</code>
                      </Button>
                    ))}
                    {!commit.parents.length && 'Empty tree'}
                  </div>
                  <span>Refs</span>
                  <div>
                    {target.refs
                      .filter((ref) => ref.tip === to && ref.group !== 'Stashes')
                      .map((ref) => (
                        <Badge className={'label ' + ref.group} key={ref.name}>
                          {ref.name}
                        </Badge>
                      ))}
                  </div>
                </div>
                <h2>{commit.subject}</h2>
                {commit.body && <p>{commit.body}</p>}
                <CommitFiles
                  {...props}
                  key={commit.id + ':' + choice}
                  files={files}
                  comparison={comparison}
                  open={(file) => update({ tab: 'Changes', path: file.path })}
                  reveal={(file) => update({ tab: 'File Tree', path: file.path })}
                  render={(file, preview) => renderDiff(file, true, preview)}
                />
              </div>
            ) : (
              <>
                <div className="revisions">
                  {pair && parent && (
                    <div>
                      <span>From</span>
                      <code>{parent.id.slice(0, 7)}</code>
                      <strong className="truncate">{parent.subject}</strong>
                      <span>{parent.author}</span>
                      <span>{parent.date}</span>
                      <Action
                        icon="swap"
                        label="Swap"
                        click={() => update({ selected: [from, to] })}
                      >
                        Swap
                      </Action>
                    </div>
                  )}
                  <div>
                    <span>{localComparison ? 'From' : pair ? 'To' : 'Commit'}</span>
                    <code>{commit.id.slice(0, 7)}</code>
                    <strong className="truncate">{commit.subject}</strong>
                    <span>{commit.author}</span>
                    <span>{commit.date}</span>
                    {localComparison && (
                      <Button onClick={() => update({ compareLocal: false })}>
                        → Working tree <Icon name="close" />
                      </Button>
                    )}
                    {comparison}
                    {comparingParents && !parents.length && <span>Empty tree</span>}
                  </div>
                </div>
                <Files
                  key={state.tab}
                  root={target.path}
                  reveal={
                    snapshot || pair || localComparison
                      ? undefined
                      : (file) => update({ tab: 'File Tree', path: file.path })
                  }
                  sections={{ [snapshot ? 'File Tree' : 'Changes']: files }}
                  chosen={chosen}
                  choose={(file) => update({ path: file.path })}
                  preview={props.preview}
                  show={() => props.setPreview(true)}
                >
                  {(chosen) =>
                    snapshot ? (
                      <section className="diff">
                        <div className="diff-head">
                          <FileIcon path={chosen.path} />
                          {chosen.path}
                        </div>
                        <div className="code scroll">
                          {lines(chosen.after).map((line, index) => (
                            <div className="line" key={index}>
                              <span className="gutter">{index + 1}</span>
                              <code>{sourceLine(chosen.path, line)}</code>
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : (
                      renderDiff(chosen)
                    )
                  }
                </Files>
              </>
            ))}
        </TabsContent>
      </Tabs>
    </section>
  )
}
