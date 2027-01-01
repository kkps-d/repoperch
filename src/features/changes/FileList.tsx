import { File, FileSearch, ListFilter } from 'lucide-react'
import { EmptyState } from '@/components/ReadState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FileIcon } from '@/components/FileIcon'
import { useMenu, copy } from '@/components/Menu'
import { useState, useLayoutEffect, useRef } from 'react'
import { Action, Divider, Filter, Icon } from '@/components/controls'
import type { Change } from '@/data/model'
import type { FileRevision } from '@/features/file-history/types'
import { EntryList } from './EntryList'
import { FileRow } from './FileRow'
import { fileEntries, type ViewMode } from './file-entries'

export function FileList({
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
    'repoperch.files.' + (review ? 'local' : 'File Tree' in sections ? 'snapshot' : 'changes')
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
  const filtered = (!!filter || hide) && !more && groups.every((group) => !group.visible.length)
  function clearFilters() {
    setFilter('')
    setHide(false)
  }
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
          {filtered && !review ? (
            <EmptyState
              icon={FileSearch}
              actions={
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            >
              No matching files
            </EmptyState>
          ) : groups.map(({ name, visible, entries, expanded }, index) => {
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
                      <EmptyState icon={filter || hide ? FileSearch : File}>
                        {filter || hide ? 'No matching files' : 'No changes'}
                      </EmptyState>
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
          ) : review && filtered ? (
            <div className="empty">
              <Button onClick={clearFilters}>Clear filters</Button>
            </div>
          ) : (
            <EmptyState icon={filtered ? ListFilter : File}>
              {filtered ? 'Adjust the file filter to see changes.' : 'No file selected'}
            </EmptyState>
          )}
        </div>
      )}
    </div>
  )
}
