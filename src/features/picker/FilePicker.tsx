import { EmptyState, PendingState, ReadError } from '@/components/ReadState'
import { Action, IconTooltip } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Directory, DirectoryEntry, DirectoryLocation } from '@repoperch/contracts'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Columns3,
  Download,
  File,
  FileJson,
  FolderOpen,
  Files,
  FileText,
  FolderGit,
  GitBranch,
  HardDrive,
  House,
  List,
  Monitor,
  Search,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { FilePickerProps, PickerPreview, PickerSelection } from './types'
import { ScrollArea } from '@/components/ui/scroll-area'

type SortField = 'name' | 'modifiedAt' | 'kind'
type Sort = { field: SortField; descending: boolean }
type Activity = 'browse' | 'inspect' | 'confirm'
type BrowseOptions = {
  position?: number
  showHidden?: boolean
  cursor?: string
  candidate?: boolean
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const fields = { name: 'Name', modifiedAt: 'Date modified', kind: 'Kind' } as const
const shortcuts = new Map([
  ['home', House],
  ['desktop', Monitor],
  ['documents', Files],
  ['downloads', Download],
])
const isRoot = (item: DirectoryLocation) => /^(?:[a-z]:)?[\\/]$/i.test(item.displayPath)

function kindOf(item: DirectoryEntry) {
  if (item.kind === 'directory') return 'Folder'
  if (item.kind === 'link') return 'Link'
  if (item.kind === 'other') return 'Other'
  const extension = item.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase()
  if (extension === 'md' || extension === 'markdown') return 'Markdown'
  if (extension === 'json') return 'JSON'
  if (extension === 'txt') return 'Text'
  return extension ? extension.toUpperCase() + ' file' : 'File'
}

function modified(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === today.toDateString()) return 'Today, ' + time
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday, ' + time
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function sizeOf(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (bytes >= 1000 && unit < units.length - 1) {
    bytes /= 1000
    unit++
  }
  return bytes.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ' + units[unit]
}

function sortItems(items: DirectoryEntry[], sort: Sort, search: string) {
  const query = search.trim().toLocaleLowerCase()
  return items
    .filter((item) => item.name.toLocaleLowerCase().includes(query))
    .sort((a, b) => {
      const folders = Number(b.kind === 'directory') - Number(a.kind === 'directory')
      if (folders) return folders
      let order = 0
      if (sort.field === 'kind') order = collator.compare(kindOf(a), kindOf(b))
      if (sort.field === 'modifiedAt') {
        if (!a.modifiedAt || !b.modifiedAt)
          return Number(Boolean(b.modifiedAt)) - Number(Boolean(a.modifiedAt))
        order = Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt)
      }
      return (order || collator.compare(a.name, b.name)) * (sort.descending ? -1 : 1)
    })
}

function itemPath(dir: Directory, entry: DirectoryEntry) {
  const path = dir.location.displayPath
  const separator = /^[a-z]:[\\/]/i.test(path) ? '\\' : '/'
  if (path.endsWith(separator)) return path + entry.name
  return path + separator + entry.name
}

function ItemIcon({ item, repository }: { item?: DirectoryEntry; repository?: boolean }) {
  if (!item || item.kind === 'directory') {
    return (
      <span className="fp-folder" aria-hidden>
        {repository && <GitBranch />}
      </span>
    )
  }
  const kind = kindOf(item)
  const Icon = kind === 'JSON' ? FileJson : kind === 'Markdown' || kind === 'Text' ? FileText : File
  return <Icon className="fp-file" aria-hidden />
}

function Places({
  locations,
  recent,
  current,
  navigate,
  disabled,
}: {
  locations: DirectoryLocation[]
  recent: DirectoryLocation[]
  current?: Directory
  navigate: (location: DirectoryLocation) => void
  disabled: boolean
}) {
  const [showRecent, setShowRecent] = useState(false)
  const favorites = locations.filter((item) => !isRoot(item))
  const roots = locations.filter(isRoot)
  const shortcutsByPath = new Map(locations.map((item) => [item.displayPath, item]))
  const active = current?.breadcrumbs
    .slice()
    .reverse()
    .find((crumb) => shortcutsByPath.has(crumb.displayPath))
  function rows(items: DirectoryLocation[], recentGroup = false) {
    return items.map((item) => {
      const Icon = isRoot(item) ? HardDrive : (shortcuts.get(item.name.toLowerCase()) ?? FolderGit)
      return (
        <Button
          key={item.displayPath}
          disabled={disabled}
          title={item.displayPath}
          aria-label={(recentGroup ? 'Recent ' : 'Open ') + item.name}
          aria-current={
            !recentGroup && active?.displayPath === item.displayPath ? 'location' : undefined
          }
          onClick={() => navigate(item)}
        >
          <Icon size={16} />
          <span className="truncate">{item.name}</span>
        </Button>
      )
    })
  }
  return (
    <ScrollArea className="fp-places" viewport={{ role: 'navigation', 'aria-label': 'Places' }}>
      <h3>Favorites</h3>
      <Button
        disabled={disabled || !recent.length}
        aria-expanded={showRecent}
        onClick={() => setShowRecent(!showRecent)}
      >
        <Clock size={16} /> Recents
      </Button>
      {showRecent && rows(recent, true)}
      {rows(favorites)}
      {roots.length > 0 && <h3>Locations</h3>}
      {rows(roots)}
    </ScrollArea>
  )
}

function Preview({
  dir,
  entry,
  preview,
  busy,
  error,
  inspect,
  navigate,
}: {
  dir: Directory
  entry?: DirectoryEntry
  preview?: PickerPreview
  busy?: Activity
  error: string
  inspect?: () => void
  navigate: (location: DirectoryLocation) => void
}) {
  const name = entry?.name ?? dir.location.name
  const kind = entry ? kindOf(entry) : 'Folder'
  const details = [...(preview?.details ?? [])]
  if (entry?.size !== undefined) details.push(['Size', sizeOf(entry.size)])
  if (entry?.modifiedAt) details.push(['Modified', modified(entry.modifiedAt)])
  if (!preview && entry) details.push(['Location', dir.location.name])
  return (
    <ScrollArea
      className="fp-preview"
      viewport={{
        role: 'complementary',
        'aria-label': 'Preview',
        'aria-live': 'polite',
      }}
    >
      <div className="fp-summary">
        <div className="fp-art">
          {preview?.icon ?? <ItemIcon item={entry} repository={Boolean(preview)} />}
        </div>
        <div>
          <strong>{name}</strong>
          <div>{preview?.kind ?? (kind === 'Markdown' ? 'Markdown document' : kind)}</div>
        </div>
      </div>
      <dl>
        {details.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {busy === 'inspect' && <PendingState>Inspecting…</PendingState>}
      {error && <ReadError>{error}</ReadError>}
      {entry?.kind === 'directory' && !entry.handle && <div>This folder is inaccessible.</div>}
      {inspect && !preview && (
        <Button variant="outline" size="default" disabled={Boolean(busy)} onClick={inspect}>
          {entry ? 'Inspect folder' : 'Inspect this folder'}
        </Button>
      )}
      {preview?.links?.length ? <h3>Linked worktrees</h3> : null}
      {preview?.links?.map((item) => (
        <Button
          key={item.displayPath}
          disabled={Boolean(busy)}
          title={item.displayPath}
          onClick={() => navigate(item)}
        >
          <FolderGit size={16} />
          <span className="truncate">{item.displayPath}</span>
        </Button>
      ))}
    </ScrollArea>
  )
}

export function FilePicker({
  mode,
  source,
  inspect,
  onConfirm,
  onCancel,
  confirmLabel,
}: FilePickerProps) {
  const [locations, setLocations] = useState<DirectoryLocation[]>([])
  const [history, setHistory] = useState<DirectoryLocation[]>([])
  const [index, setIndex] = useState(-1)
  const [recent, setRecent] = useState<DirectoryLocation[]>([])
  const [columns, setColumns] = useState<Directory[]>([])
  const [hidden, setHidden] = useState(false)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>({ field: 'name', descending: false })
  const [columnView, setColumnView] = useState(false)
  const [showPreview, setShowPreview] = useState(true)
  const [entry, setEntry] = useState<DirectoryEntry>()
  const [preview, setPreview] = useState<PickerPreview>()
  const [busy, setBusy] = useState<Activity>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<() => void>()
  const pending = useRef<AbortController>(undefined)
  const list = useRef<HTMLDivElement>(null)
  const pathBar = useRef<HTMLElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const dir = columns.at(-1)
  const items = useMemo(() => sortItems(dir?.items ?? [], sort, search), [dir, sort, search])
  const confirming = busy === 'confirm'
  const browsing = busy === 'browse'
  const selection = dir && getSelection(dir, entry)
  const valid =
    selection && (mode === 'file' ? selection.kind === 'file' : selection.kind === 'directory')
  const canConfirm = valid && !busy && !retry && (mode !== 'repository' || Boolean(preview))

  function getSelection(folder: Directory, item?: DirectoryEntry): PickerSelection | undefined {
    if (!item) return { ...folder.location, kind: 'directory' }
    if (!item.handle || (item.kind !== 'directory' && item.kind !== 'file')) return
    return {
      name: item.name,
      handle: item.handle,
      kind: item.kind,
      displayPath: itemPath(folder, item),
      entry: item,
    }
  }

  async function run(
    activity: Activity,
    action: (signal: AbortSignal) => Promise<void>,
    retryAction?: () => void,
  ) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setError('')
    setRetry(undefined)
    setBusy(activity)
    try {
      await action(controller.signal)
    } catch (issue) {
      if (!controller.signal.aborted) {
        setError(issue instanceof Error ? issue.message : 'The request failed. Try again.')
        setRetry(() => retryAction)
      }
    } finally {
      if (!controller.signal.aborted) setBusy(undefined)
    }
  }

  function loadLocations() {
    setColumns([])
    setLocations([])
    setHistory([])
    setIndex(-1)
    setRecent([])
    setEntry(undefined)
    setPreview(undefined)
    setSearch('')
    setHidden(false)
    void run(
      'browse',
      async (signal) => {
        const places = await source.locations(signal)
        if (signal.aborted) return
        setLocations(places)
        const initial = places.find((item) => !isRoot(item)) ?? places[0]
        if (initial) navigate(initial, { showHidden: false, position: 0 })
      },
      loadLocations,
    )
  }

  useEffect(() => {
    loadLocations()
    return () => pending.current?.abort()
  }, [source])

  function navigate(location: DirectoryLocation, options: BrowseOptions = {}) {
    const { position, showHidden = hidden, cursor, candidate } = options
    setHidden(showHidden)
    void run(
      'browse',
      async (signal) => {
        const result = await source
          .browse({ handle: location.handle, hidden: showHidden, cursor }, signal)
          .catch((issue) => {
            if (!signal.aborted) setHidden(hidden)
            throw issue
          })
        if (signal.aborted) return
        if (cursor && dir) {
          setColumns([
            ...columns.slice(0, -1),
            { ...result, items: [...dir.items, ...result.items] },
          ])
          return
        }
        const path = result.location.displayPath
        const ancestorPaths = new Set(result.breadcrumbs.map((crumb) => crumb.displayPath))
        ancestorPaths.delete(path)
        setColumns((previous) => [
          ...previous.filter((column) => ancestorPaths.has(column.location.displayPath)),
          result,
        ])
        if (position === undefined) {
          const next = [...history.slice(0, index + 1), result.location].slice(-50)
          setHistory(next)
          setIndex(next.length - 1)
        } else {
          setIndex(position)
          setHistory((previous) => {
            const next = [...previous]
            next[position] = result.location
            return next
          })
        }
        setRecent((previous) =>
          [result.location, ...previous.filter((item) => item.displayPath !== path)].slice(0, 10),
        )
        if (path !== dir?.location.displayPath) setSearch('')
        setEntry(undefined)
        setPreview(undefined)
        list.current?.focus()
        if (candidate && mode === 'repository') readPreview(getSelection(result)!)
      },
      () => navigate(location, options),
    )
  }

  function readPreview(target: PickerSelection) {
    if (!inspect) return
    setPreview(undefined)
    void run('inspect', async (signal) => {
      const result = await inspect(target, signal)
      if (!signal.aborted) setPreview(result)
    })
  }

  function select(item?: DirectoryEntry) {
    if (!dir || item === entry || browsing || confirming) return
    pending.current?.abort()
    setBusy(undefined)
    setEntry(item)
    setPreview(undefined)
    setError('')
    setRetry(undefined)
    const target = getSelection(dir, item)
    if (target && mode === 'repository' && item?.candidate && target.kind === 'directory')
      readPreview(target)
  }

  function confirm() {
    if (canConfirm && selection) void run('confirm', (signal) => onConfirm(selection, signal))
  }

  function activate(item: DirectoryEntry, folder: Directory) {
    const target = getSelection(folder, item)
    if (!target) return
    if (target.kind === 'directory') navigate(target, { candidate: item.candidate })
    else confirm()
  }

  function changeSearch(value: string) {
    setSearch(value)
    if (entry && !entry.name.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase()))
      select()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (confirming || browsing || event.nativeEvent.isComposing) return
    const key = event.key
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'f') {
      event.preventDefault()
      searchBox.current?.focus()
      return
    }
    if (event.target === searchBox.current) {
      if (key === 'Escape' && search) {
        event.preventDefault()
        changeSearch('')
      } else if (key === 'ArrowDown' || key === 'Enter') {
        event.preventDefault()
        list.current?.focus()
        select(items[0])
      }
      return
    }
    if (event.altKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const next = index + (key === 'ArrowLeft' ? -1 : 1)
      if (history[next]) navigate(history[next], { position: next })
      event.preventDefault()
      return
    }
    if (!dir || !list.current?.contains(event.target as Node)) return
    if (
      event.target !== list.current &&
      !(event.target as HTMLElement).hasAttribute('aria-pressed')
    )
      return
    const current = entry ? items.indexOf(entry) : -1
    if (key === 'ArrowDown') select(items[Math.min(current + 1, items.length - 1)])
    else if (key === 'ArrowUp') select(items[Math.max(0, current - 1)])
    else if (key === 'Home') select(items[0])
    else if (key === 'End') select(items.at(-1))
    else if (key === 'ArrowLeft' || key === 'Backspace') {
      if (dir.parent) navigate(dir.parent)
    } else if (key === 'ArrowRight' || key === 'Enter') {
      if (entry) activate(entry, dir)
      else confirm()
    } else if (key === ' ') setShowPreview(!showPreview)
    else return
    event.preventDefault()
    list.current.focus()
  }

  useEffect(() => {
    const active = list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    else list.current?.scrollTo({ top: 0 })
  }, [entry, dir?.location.displayPath, columnView, sort])

  useEffect(() => {
    const path = pathBar.current
    const container = list.current?.closest<HTMLElement>('.fp-columns, .fp-list')
    if (!path || !container) return
    const showEnd = () => {
      path.scrollLeft = path.scrollWidth
      container.scrollLeft = container.scrollWidth
    }
    const observer = new ResizeObserver(showEnd)
    observer.observe(path)
    observer.observe(container)
    return () => observer.disconnect()
  }, [entry, dir?.location.displayPath, columnView, showPreview])

  const path = dir?.breadcrumbs ?? []
  const disabled = confirming || browsing
  const label =
    confirmLabel ??
    (mode === 'repository' ? 'Add and open' : mode === 'file' ? 'Open file' : 'Select folder')
  const errorInPreview = error && !retry && !preview
  const inspectFolder =
    inspect && selection && mode === 'repository' && selection.kind === 'directory'
      ? () => {
          setShowPreview(true)
          readPreview(selection)
        }
      : undefined
  const seen = new Set([dir?.location.displayPath])
  const groups = [path.slice(0, -1).reverse(), locations, recent]
    .map((group) =>
      group.filter((item) => {
        if (seen.has(item.displayPath)) return false
        seen.add(item.displayPath)
        return true
      }),
    )
    .filter((group) => group.length)
  return (
    <div className="fp" onKeyDown={onKeyDown}>
      <Places {...{ locations, recent, current: dir, navigate, disabled }} />
      <div className="fp-main">
        <div className="fp-toolbar">
          <Action
            icon="left"
            label="Back"
            disabled={disabled || index <= 0}
            click={() => navigate(history[index - 1], { position: index - 1 })}
          />
          <Action
            icon="right"
            label="Forward"
            disabled={disabled || index >= history.length - 1}
            click={() => navigate(history[index + 1], { position: index + 1 })}
          />
          <Action
            icon="up"
            label="Parent folder"
            disabled={disabled || !dir?.parent}
            click={() => dir?.parent && navigate(dir.parent)}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                className="fp-current"
                disabled={disabled || !groups.length}
                title={dir?.location.displayPath}
              >
                <span className="truncate">{dir?.location.name ?? 'Locations'}</span>
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {groups.map(
                (group, i) =>
                  group.length > 0 && (
                    <div key={i}>
                      {i > 0 && <DropdownMenuSeparator />}
                      {group.map((item) => (
                        <DropdownMenuItem key={item.displayPath} onSelect={() => navigate(item)}>
                          <span className="truncate" title={item.displayPath}>
                            {item.displayPath}
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </div>
                  ),
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <ToggleGroup
            type="single"
            aria-label="Folder view"
            value={columnView ? 'columns' : 'list'}
            onValueChange={(value) => {
              if (value) setColumnView(value === 'columns')
            }}
          >
            <IconTooltip label="List view">
              <ToggleGroupItem value="list" aria-label="List view">
                <List />
              </ToggleGroupItem>
            </IconTooltip>
            <IconTooltip label="Column view">
              <ToggleGroupItem value="columns" aria-label="Column view">
                <Columns3 />
              </ToggleGroupItem>
            </IconTooltip>
          </ToggleGroup>
          <Action
            icon="preview"
            label={showPreview ? 'Hide preview' : 'Show preview'}
            active={showPreview}
            click={() => setShowPreview(!showPreview)}
          />
          <div className="fp-search">
            <Search />
            <Input
              ref={searchBox}
              aria-label="Search this folder"
              placeholder="Search this folder"
              value={search}
              disabled={disabled}
              onChange={(event) => changeSearch(event.target.value)}
            />
            {search && <Action icon="close" label="Clear search" click={() => changeSearch('')} />}
          </div>
        </div>
        <div className="fp-content">
          <div className={columnView ? 'fp-columns' : 'fp-list'}>
            {columnView &&
              columns.slice(0, -1).map((folder, i) => (
                <ScrollArea key={folder.location.displayPath} className="fp-column">
                  {sortItems(folder.items, sort, '').map((item) => (
                    <button
                      key={item.name}
                      title={item.name}
                      disabled={disabled || !item.handle || item.kind !== 'directory'}
                      aria-pressed={itemPath(folder, item) === columns[i + 1].location.displayPath}
                      className="fp-row"
                      aria-label={'Open ' + item.name}
                      onClick={() => activate(item, folder)}
                    >
                      <ItemIcon item={item} />
                      <span className="truncate">{item.name}</span>
                      {item.kind === 'directory' && <ChevronRight size={14} />}
                    </button>
                  ))}
                </ScrollArea>
              ))}
            <ScrollArea
              className="fp-column"
              viewport={{
                ref: list,
                role: 'group',
                tabIndex: 0,
                'aria-label': 'Folder contents',
                'aria-busy': browsing,
                onClick: (event) => {
                  if (
                    event.target === event.currentTarget ||
                    event.target === event.currentTarget.firstElementChild
                  )
                    select()
                },
              }}
            >
              {!columnView && (
                <div className="fp-head">
                  {(Object.keys(fields) as SortField[]).map((field) => (
                    <Button
                      key={field}
                      onClick={() =>
                        setSort({
                          field,
                          descending: sort.field === field && !sort.descending,
                        })
                      }
                    >
                      {fields[field]}{' '}
                      {sort.field === field && (sort.descending ? <ChevronDown /> : <ChevronUp />)}
                    </Button>
                  ))}
                </div>
              )}
              {dir &&
                items.map((item) => (
                  <button
                    key={item.name}
                    className="fp-row"
                    tabIndex={-1}
                    title={item.name}
                    aria-label={item.name}
                    aria-pressed={entry === item}
                    disabled={disabled}
                    onClick={() =>
                      columnView && item.kind === 'directory' && item.handle
                        ? activate(item, dir)
                        : select(item)
                    }
                    onDoubleClick={() => !columnView && activate(item, dir)}
                  >
                    <ItemIcon item={item} />
                    <span className="truncate">{item.name}</span>
                    {columnView ? (
                      item.kind === 'directory' && <ChevronRight size={14} />
                    ) : (
                      <>
                        <span className="fp-date">{modified(item.modifiedAt)}</span>
                        <span className="fp-kind">{kindOf(item)}</span>
                      </>
                    )}
                  </button>
                ))}
              {browsing && !dir?.nextCursor && <PendingState>Reading folders…</PendingState>}
              {!browsing && dir && !items.length && (
                <EmptyState icon={search ? Search : FolderOpen}>
                  {search ? 'No matches in loaded entries.' : 'This folder is empty.'}
                </EmptyState>
              )}
              {!browsing && !dir && !locations.length && !error && (
                <EmptyState icon={HardDrive}>No locations available.</EmptyState>
              )}
              {dir?.nextCursor && (
                <Button
                  className="fp-row fp-more"
                  aria-busy={browsing}
                  disabled={disabled}
                  onClick={() => navigate(dir.location, { cursor: dir.nextCursor! })}
                >
                  More entries
                </Button>
              )}
            </ScrollArea>
          </div>
          {showPreview && !dir && <div className="fp-preview" aria-hidden />}
          {showPreview && dir && (
            <Preview
              {...{ dir, entry, preview, busy }}
              navigate={(worktree) => navigate(worktree, { candidate: true })}
              error={errorInPreview ? error : ''}
              inspect={inspectFolder}
            />
          )}
        </div>
        {error && (!showPreview || !errorInPreview) && (
          <ReadError
            actions={
              retry && (
                <>
                  <Button variant="secondary" onClick={retry}>
                    Retry
                  </Button>
                  {retry !== loadLocations && (
                    <Button onClick={loadLocations}>Reload locations</Button>
                  )}
                </>
              )
            }
          >
            {error}
          </ReadError>
        )}
        <nav ref={pathBar} className="fp-path" aria-label="Folder path">
          <HardDrive size={16} />
          {path.map((item, i) => (
            <div key={item.displayPath}>
              {i > 0 && <ChevronRight size={12} />}
              <Button
                className="truncate"
                disabled={disabled}
                title={item.displayPath}
                aria-label={'Go to ' + item.name}
                aria-current={!entry && i === path.length - 1 ? 'location' : undefined}
                onClick={() => (i === path.length - 1 ? select() : navigate(item))}
              >
                {item.name}
              </Button>
            </div>
          ))}
          {entry && (
            <div>
              <ChevronRight size={12} />
              <strong title={entry.name} className="truncate">
                {entry.name}
              </strong>
            </div>
          )}
          {!showPreview && inspectFolder && !preview && (
            <Button onClick={inspectFolder} disabled={Boolean(busy)}>
              {entry ? 'Inspect folder' : 'Inspect this folder'}
            </Button>
          )}
        </nav>
      </div>
      <div className="fp-footer">
        <label>
          <input
            type="checkbox"
            checked={hidden}
            disabled={!dir || disabled}
            onChange={(event) => {
              if (!dir) return
              navigate(dir.location, { position: index, showHidden: event.target.checked })
            }}
          />{' '}
          Show hidden items
        </label>
        <Button variant="outline" size="default" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="default" size="default" disabled={!canConfirm} onClick={confirm}>
          {confirming ? 'Opening…' : label}
        </Button>
      </div>
    </div>
  )
}
