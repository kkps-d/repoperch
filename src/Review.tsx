import { FileIcon } from './FileIcon'
import { useMenu, copy } from './Menu'
import { useState, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { Action, Divider, Filter, Icon } from './controls'
import { targets, changes, revision, refs, type Change } from './fixtures'
import type { Page } from './main'

type Props = {
  state: Page
  update: (patch: Partial<Page>) => void
  target: number
  split: boolean
  setSplit: Dispatch<SetStateAction<boolean>>
  preview: boolean
  setPreview: Dispatch<SetStateAction<boolean>>
}
const endpoints: Record<string, string> = {
  Staged: 'HEAD → Index',
  Unstaged: 'Index → Working tree',
  Conflicts: 'Ours → Working tree',
}
// Lightweight highlighting for the TypeScript samples in the fixture adapter.
const tokens =
  /(\/\/.*|'[^']*'|"[^"]*"|\b(?:const|export|interface|return|function|import|from|await|if)\b|\b(?:string|number|Options|Partial)\b|\b\d+\b)/g
function sourceLine(path: string, text: string) {
  if (!path.endsWith('.ts')) return text
  return text.split(tokens).map((token, index) => {
    if (index % 2 === 0) return token
    let color = '#cdb3ff'
    if (token.startsWith('//')) color = '#a4b8b3'
    else if (/^['"]/.test(token)) color = '#a6ddb0'
    else if (/^\d/.test(token)) color = '#ffd084'
    else if (/^(string|number|Options|Partial)$/.test(token)) color = '#85ceff'
    return (
      <span key={index} style={{ color }}>
        {token}
      </span>
    )
  })
}
const badges: Record<string, [string, string]> = {
  '?': ['+', 'Untracked'],
  A: ['+', 'Added'],
  D: ['−', 'Deleted'],
  M: ['M', 'Modified'],
  '!': ['!', 'Conflict'],
  R: ['R', 'Renamed'],
  C: ['C', 'Copied'],
}
function Status({ status }: { status: string }) {
  const [symbol, label] = badges[status] ?? [status, status]
  return (
    <span className={'status status-' + label} role="img" aria-label={label} title={label}>
      {symbol}
    </span>
  )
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
}) {
  const menu = useMenu()
  return (
    <button
      onContextMenu={(event) => {
        if (!selected) selectRow?.()
        menu(event, [
          ['Open', open ?? choose],
          !!reveal && file.status !== 'D' && ['Show in File Tree', reveal],
          null,
          ['Copy Path', () => copy(file.path)],
          ['Copy Full Path', () => copy(root + '/' + file.path)],
        ])
      }}
      className={'file-row ' + (selected ? 'chosen' : '')}
      style={mode === 'Tree' ? { paddingLeft: 22 + depth * 14 } : undefined}
      aria-current={selected || undefined}
      onClick={choose}
      title={file.path}
      onKeyDown={(event) => {
        if (event.key === ' ' && preview) {
          event.preventDefault()
          if (open) open()
          else choose()
          preview()
        }
      }}
    >
      {file.status && <Status status={file.status} />}
      <FileIcon path={file.path} />
      <span className="truncate">{mode === 'List' ? file.path : file.path.split('/').at(-1)}</span>
      {mode === 'Combined List' && (
        <span className="parent-path truncate">{file.path.split('/').slice(0, -1).join('/')}</span>
      )}
    </button>
  )
}
function lines(text?: string) {
  if (!text) return []
  const result = text.split(/\r?\n/)
  if (result.at(-1) === '') result.pop()
  return result
}
function Preview({ children, close }: { children: React.ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="file-preview"
      aria-label="File preview"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === ' ' && e.target === e.currentTarget)) {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {children}
    </dialog>
  )
}
function Diff({
  file,
  caption,
  split,
  setSplit,
  preview,
  setPreview,
}: Pick<Props, 'split' | 'setSplit' | 'preview' | 'setPreview'> & { file: Change; caption: string }) {
  const [wrap, setWrap] = useState(false)
  const [find, setFind] = useState(false)
  const [query, setQuery] = useState('')
  const [whole, setWhole] = useState(false)
  const [wide, setWide] = useState(true)
  const [previewSplit, setPreviewSplit] = useState(true)
  const [line, setLine] = useState('')
  const left = lines(file.before)
  const right = lines(file.after)
  let start = 0,
    end = 0
  while (start < Math.min(left.length, right.length) && left[start] === right[start]) start++
  while (end < Math.min(left.length, right.length) - start && left.at(-1 - end) === right.at(-1 - end))
    end++
  const before = left.slice(start, left.length - end)
  const after = right.slice(start, right.length - end)
  const context = whole ? Infinity : 3
  const first = Math.max(0, start - context)
  const last = Math.min(end, context)
  const columns = wide && (preview ? previewSplit : split)
  const code = (
    text: string,
    old: number | undefined,
    next: number | undefined,
    sign: string,
    side = '',
  ) => {
    const id = side + '-' + (old ?? '') + '-' + (next ?? '')
    const highlighted = query && text.toLowerCase().includes(query.toLowerCase())
    return (
      <div
        key={id}
        className={
          'line ' +
          (sign === '+' ? 'add' : sign === '-' ? 'remove' : '') +
          (highlighted ? ' hit' : '') +
          (line === id ? ' marked' : '')
        }
      >
        {side !== 'right' && (
          <button className="gutter" onClick={() => setLine(id)}>
            {old}
          </button>
        )}
        {side !== 'left' && (
          <button className="gutter" onClick={() => setLine(id)}>
            {next}
          </button>
        )}
        <span>{sign}</span>
        <code>{sourceLine(file.path, text)}</code>
      </div>
    )
  }
  const unchanged = (old: number, next: number) =>
    columns ? (
      <div className="pair" key={old}>
        {code(left[old - 1], old, undefined, '', 'left')}
        {code(right[next - 1], undefined, next, '', 'right')}
      </div>
    ) : (
      code(left[old - 1], old, next, '')
    )
  const content = (
    <section
      className={'diff ' + (preview ? 'preview' : '')}
      ref={(element) => {
        if (element) setWide(element.clientWidth >= 500)
      }}
      onKeyDown={(event) => {
        if (event.key === '/' && event.target instanceof HTMLButtonElement) {
          event.preventDefault()
          setFind(true)
        }
      }}
    >
      <div className="diff-head">
        <FileIcon path={file.path} />
        <strong className="truncate" title={file.path}>
          {file.path}
        </strong>
        <span className="caption">{caption}</span>
        <div className="actions">
          <Action icon="find" label="Find in diff" active={find} click={() => setFind(!find)} />
          <Action
            icon="list"
            label="Unified"
            active={!columns}
            click={() => (preview ? setPreviewSplit(false) : setSplit(false))}
          />
          <Action
            icon="split"
            label="Split"
            active={columns}
            click={() => (wide ? (preview ? setPreviewSplit(true) : setSplit(true)) : setPreview(true))}
          />
          <Action
            icon="expand"
            label={preview ? 'Close preview' : 'Open preview'}
            click={() => setPreview(!preview)}
          />
        </div>
      </div>
      <div className="diff-info">
        <span className="added">+{after.length}</span>
        <span className="removed">−{before.length}</span>
        <button aria-pressed={whole} onClick={() => setWhole(!whole)}>
          Whole file
        </button>
        <button aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          Wrap
        </button>
      </div>
      {find && <Filter placeholder="Find in diff" value={query} update={setQuery} />}
      <div className={'code scroll ' + (wrap ? 'wrap' : '')}>
        {(left.length > 0 || right.length > 0) && (
          <div className="hunk">
            @@ -{left.length ? first + 1 : 0},{start - first + before.length + last} +
            {right.length ? first + 1 : 0},{start - first + after.length + last} @@
          </div>
        )}
        {!left.length && !right.length && <p className="empty">Empty file</p>}
        {Array.from({ length: start - first }, (_, index) =>
          unchanged(first + index + 1, first + index + 1),
        )}
        {columns ? (
          Array.from({ length: Math.max(before.length, after.length) }, (_, index) => (
            <div className="pair" key={'edit-' + index}>
              {index < before.length ? (
                code(before[index], start + index + 1, undefined, '-', 'left')
              ) : (
                <div className="padding-cell" />
              )}
              {index < after.length ? (
                code(after[index], undefined, start + index + 1, '+', 'right')
              ) : (
                <div className="padding-cell" />
              )}
            </div>
          ))
        ) : (
          <>
            {before.map((text, index) => code(text, start + index + 1, undefined, '-'))}
            {after.map((text, index) => code(text, undefined, start + index + 1, '+'))}
          </>
        )}
        {Array.from({ length: last }, (_, index) =>
          unchanged(left.length - end + index + 1, right.length - end + index + 1),
        )}
      </div>
      {preview && <div className="preview-help">Space to close · ↑ ↓ to move between files</div>}
    </section>
  )
  return preview ? <Preview close={() => setPreview(false)}>{content}</Preview> : content
}

type FileEntry = { file: Change; depth: number } | { folder: string; depth: number; expanded: boolean }
function fileEntries(
  files: Change[],
  mode: ViewMode,
  closed: Set<string>,
  section: string,
  searching: boolean,
) {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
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
}: {
  root: string
  reveal?: (path: string) => void
  sections: Record<string, Change[]>
  chosen?: Change
  choose: (file: Change, side: string) => void
  show: () => void
  preview: boolean
  children: (file: Change, side: string) => React.ReactNode
  review?: boolean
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
      const filterHeight = element.querySelector('.file-filter')?.clientHeight ?? 44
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
      (file) => (!hide || file.status !== '?') && file.path.toLowerCase().includes(filter.toLowerCase()),
    )
    const entries = fileEntries(visible, mode, closed, name, !!filter)
    return { name, visible, entries, expanded: !folded.includes(name) }
  })
  const rows = groups.flatMap(({ name, entries, expanded }) =>
    expanded ? entries.flatMap((entry) => ('file' in entry ? [{ file: entry.file, name }] : [])) : [],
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
    if (!preview && !(event.target instanceof HTMLElement && event.target.closest('.file-row'))) return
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
            <button
              title="File view options"
              aria-label="File view options"
              aria-haspopup="menu"
              onClick={(e) =>
                menu(e, [
                  ...(['Tree', 'List', 'Combined List'] as const).map(
                    (value) =>
                      [(mode === value ? '✓ ' : '') + 'View as ' + value, () => switchMode(value)] as [
                        string,
                        () => void,
                      ],
                  ),
                  ...(review
                    ? [
                        null,
                        [(hide ? '✓ ' : '') + 'Hide Untracked Files', () => setHide(!hide)] as [
                          string,
                          () => void,
                        ],
                      ]
                    : []),
                ])
              }
            >
              <Icon name={mode === 'Tree' ? 'tree' : 'list'} />
            </button>
            {hide && (
              <Action icon="filter" label="Show untracked files" active click={() => setHide(false)} />
            )}
          </div>
          {groups.map(({ name, visible, entries, expanded }, index) => {
            return (
              <div
                key={name}
                className="file-group"
                style={{
                  flex: expanded ? (index === 0 ? upperHeight : listHeight - upperHeight) : 'none',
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
                  <span className="count">
                    {visible.length}
                    {filter || hide ? '/' + sections[name].length : ''}
                  </span>
                </button>
                {expanded && (
                  <div className={mode === 'Combined List' ? 'scroll combined' : 'scroll'}>
                    {mode === 'Combined List' && (
                      <div className="file-columns">
                        <span>Name</span>
                        <span>Location</span>
                      </div>
                    )}
                    {entries.map((entry) => {
                      if ('folder' in entry) {
                        const { folder, expanded, depth } = entry
                        return (
                          <button
                            key={folder}
                            className="folder"
                            style={{ paddingLeft: 6 + depth * 14 }}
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
                      return (
                        <FileRow
                          mode={mode}
                          depth={depth}
                          root={root}
                          selectRow={() => choose(file, name)}
                          reveal={reveal ? () => reveal(file.path) : undefined}
                          key={file.path}
                          file={file}
                          selected={file === current?.file}
                          choose={() => {
                            choose(file, name)
                            setDetail(true)
                          }}
                          preview={snapshot ? undefined : show}
                        />
                      )
                    })}
                    {!visible.length && (
                      <p className="empty">{filter || hide ? 'No matching files' : 'No changes'}</p>
                    )}
                  </div>
                )}
                {index === 0 && names.length > 1 && folded.length === 0 && (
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
            <button onClick={() => setDetail(false)}>
              <Icon name="left" />
              Back to files
            </button>
          )}
          {current ? (
            children(current.file, current.name)
          ) : (
            <div className="empty">
              {filter || hide ? (
                <button
                  onClick={() => {
                    setFilter('')
                    setHide(false)
                  }}
                >
                  Clear filters
                </button>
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
export function Review(props: Props & { files: Record<string, Change[]>; history: () => void }) {
  const { files, state, update, history } = props
  const side = files[state.side]?.some((file) => file.path === state.file)
    ? state.side
    : (Object.keys(files).find((name) => files[name].some((file) => file.path === state.file)) ??
      Object.keys(files)[0])
  const chosen = files[side]?.find((file) => file.path === state.file) ?? files[side]?.[0]
  if (!chosen)
    return (
      <div className="empty">
        Working tree clean<button onClick={history}>All Commits</button>
      </div>
    )
  return (
    <Files
      root={targets[props.target].path}
      sections={files}
      chosen={chosen}
      review
      choose={(file, side) => update({ file: file.path, side })}
      preview={props.preview}
      show={() => props.setPreview(true)}
    >
      {(chosen, side) => (
        <Diff
          {...props}
          key={side + chosen.path}
          file={chosen}
          caption={chosen.status === '?' ? 'Untracked' : endpoints[side]}
        />
      )}
    </Files>
  )
}

export function Inspector(props: Props & { select: (indices: number[]) => void }) {
  const { state, update, target, select } = props
  const [all, setAll] = useState(false)
  const [inline, setInline] = useState('')
  const pair = state.selected.length === 2
  const [to, from] = state.selected
  const commit = revision(target, to)
  const baseline = pair ? from : commit.parents[state.parent]
  const parent = baseline === undefined ? undefined : revision(target, baseline)
  const list = changes(parent?.tree ?? {}, commit.tree)
  const snapshot = state.tab === 'File Tree'
  const files = snapshot
    ? Object.entries(commit.tree)
        .sort()
        .map(([path, after]) => ({ path, after, status: '' }))
    : list
  const chosen = files.find((file) => file.path === state.path) ?? files[0]
  const count = state.selected.length
  return (
    <section className={'inspector ' + (state.collapsed ? 'collapsed' : '')}>
      <div className="tabs">
        {['Commit', 'Changes', 'File Tree'].map((name) => (
          <button
            key={name}
            className={state.tab === name ? 'active' : ''}
            disabled={count > 1 && name !== 'Changes'}
            onClick={() => update({ tab: name, collapsed: false })}
          >
            {name}
          </button>
        ))}
        <div className="actions">
          <Action
            icon={state.expanded ? 'collapse' : 'expand'}
            label={state.expanded ? 'Restore split' : 'Expand inspector'}
            click={() => update({ expanded: !state.expanded, collapsed: false })}
          />
          <Action
            icon={state.collapsed ? 'up' : 'down'}
            label={state.collapsed ? 'Show details' : 'Collapse details'}
            click={() => update({ collapsed: !state.collapsed, expanded: false })}
          />
        </div>
      </div>
      {!state.collapsed &&
        (count > 2 ? (
          <div className="empty">
            {count} commits selected
            <button
              onClick={() =>
                navigator.clipboard.writeText(
                  [...state.selected]
                    .sort((a, b) => a - b)
                    .map((index) => revision(target, index).id)
                    .join('\n'),
                )
              }
            >
              Copy IDs
            </button>
          </div>
        ) : state.tab === 'Commit' ? (
          <div
            className="commit-detail scroll"
            onKeyDown={(event) => {
              if (!props.preview || event.target instanceof HTMLInputElement) return
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
              event.preventDefault()
              const index = list.findIndex((file) => file.path === inline)
              const next = list[index + (event.key === 'ArrowDown' ? 1 : -1)]
              if (next) setInline(next.path)
            }}
          >
            <div className="metadata">
              <span>Author</span>
              <strong>{commit.author}</strong>
              <span>{commit.date} UTC</span>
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
                  <button
                    key={index}
                    title={revision(target, index).subject}
                    onClick={() => select([index])}
                  >
                    <code>{revision(target, index).id.slice(0, 7)}</code>
                  </button>
                ))}
                {!commit.parents.length && 'Empty tree'}
              </div>
              <span>Refs</span>
              <div>
                {refs(target)
                  .filter((ref) => ref.tip === to && ref.group !== 'Stashes')
                  .map((ref) => (
                    <span className={'label ' + ref.group} key={ref.name}>
                      {ref.name}
                    </span>
                  ))}
              </div>
            </div>
            <h2>{commit.subject}</h2>
            {commit.body && <p>{commit.body}</p>}
            <div className="section-title">
              {list.length} changed files
              <button onClick={() => setAll(!all)}>{all ? 'Collapse all' : 'Expand all'}</button>
            </div>
            {list.map((file) => (
              <div key={file.path}>
                <FileRow
                  open={() => setInline(file.path)}
                  root={targets[target].path}
                  reveal={() => update({ tab: 'File Tree', path: file.path })}
                  file={file}
                  selected={inline === file.path}
                  choose={() => setInline(inline === file.path ? '' : file.path)}
                  preview={() => props.setPreview(true)}
                />
                {(all || inline === file.path) && (
                  <Diff
                    {...props}
                    setPreview={(value) => {
                      setInline(file.path)
                      props.setPreview(value)
                    }}
                    preview={props.preview && inline === file.path}
                    file={file}
                    caption="Parent → Commit"
                  />
                )}
              </div>
            ))}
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
                  <Action icon="swap" label="Swap" click={() => update({ selected: [from, to] })}>
                    Swap
                  </Action>
                </div>
              )}
              <div>
                <span>{pair ? 'To' : 'Commit'}</span>
                <code>{commit.id.slice(0, 7)}</code>
                <strong className="truncate">{commit.subject}</strong>
                <span>{commit.author}</span>
                <span>{commit.date}</span>
                {!pair && !snapshot && (
                  <select
                    aria-label="Parent"
                    value={state.parent}
                    onChange={(event) => update({ parent: Number(event.target.value) })}
                  >
                    {commit.parents.map((index, i) => (
                      <option key={index} value={i}>
                        Parent {i + 1} · {revision(target, index).id.slice(0, 7)}
                      </option>
                    ))}
                    {!commit.parents.length && <option>Empty tree</option>}
                  </select>
                )}
              </div>
            </div>
            <Files
              key={state.tab}
              root={targets[target].path}
              reveal={snapshot || pair ? undefined : (path) => update({ tab: 'File Tree', path })}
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
                  <Diff
                    {...props}
                    key={chosen.path}
                    file={chosen}
                    caption={pair ? 'From → To' : 'Parent → Commit'}
                  />
                )
              }
            </Files>
          </>
        ))}
    </section>
  )
}
