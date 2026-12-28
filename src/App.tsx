import type { Target } from '@forkette/contracts'
import { useMenu, copy } from './Menu'
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Action, Divider, Filter, Icon } from './controls'
import { Graph } from './Graph'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { identity, type Checkout, type Provider, type Ref } from './data/model'
import { workingQuery, searchQuery, targetKey } from './data/queries'
import { initialWorkspace, page, searchModes, serialize, type Page } from './workspace'
import { ReadState, EmptyInventory } from './ReadState'
import { FileTools } from './Timeline'
import { Inspector, Review } from './Review'
import './style.css'

function dialogKey(event: ReactKeyboardEvent<HTMLElement>) {
  const dialog = event.currentTarget
  const controls = [...dialog.querySelectorAll<HTMLElement>('input, button:not(:disabled)')]
  const current = controls.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'Tab') {
    event.preventDefault()
    const offset = event.shiftKey ? -1 : 1
    controls[(current + controls.length + offset) % controls.length]?.focus()
    return
  }
  const choices = controls.filter((control) => !control.closest('.header'))
  const index = choices.indexOf(controls[current])
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    choices[(index + direction + choices.length) % choices.length]?.focus()
  }
  if (
    event.key === 'Enter' &&
    event.target instanceof HTMLInputElement &&
    !event.nativeEvent.isComposing
  ) {
    choices.find((control) => control.tagName === 'BUTTON')?.click()
  }
}

type View = Page['view']
type Navigation = { route?: Target; navigate: (target: Target, replace?: boolean) => void }

export function App({ provider, ...navigation }: Navigation & { provider: Provider }) {
  const result = useQuery({
    queryKey: ['inventory', provider.namespace],
    queryFn: ({ signal }) => provider.inventory(signal),
  })
  if (!result.data) return <ReadState result={result} label="repositories" />
  if (!result.data.length) return <EmptyInventory refresh={() => void result.refetch()} />
  return (
    <Workspace
      {...navigation}
      provider={provider}
      targets={result.data}
      key={JSON.stringify(result.data.map((t) => [identity(t), t.generation]))}
    />
  )
}

function Workspace({
  provider,
  targets,
  route,
  navigate,
}: Navigation & { provider: Provider; targets: Checkout[] }) {
  const workspaceKey = 'forkette.' + provider.namespace + '.workspace.v2'
  const [saved] = useState(() => initialWorkspace(targets, provider.defaults ?? [0], workspaceKey))
  const client = useQueryClient()
  const [tabs, setTabs] = useState(saved.tabs)
  const requested = route ? targets.findIndex((t) => identity(t) === identity(route)) : -1
  const active = requested >= 0 ? requested : saved.active
  const target = targets[active]
  const setActive = (i: number) => navigate(targets[i])
  useEffect(() => {
    if (requested < 0) {
      if (route) setPanel('Open')
      navigate(target, true)
    } else if (route !== undefined)
      setTabs((current) => (current.includes(active) ? current : [...current, active]))
  }, [requested, active])
  const [pages, setPages] = useState(saved.pages)
  const [panel, setPanel] = useState(saved.tabs.length || requested >= 0 ? '' : 'Open')
  const [drawer, setDrawer] = useState(false)
  const [hidden, setHidden] = useState(saved.hidden)
  const demo = import.meta.env.DEV ? provider.scenarios : undefined
  const [simulate, setSimulate] = useState(false)
  const [observed, setObserved] = useState('')
  const [offline, setOffline] = useState(false)
  const live = simulate && active === demo?.target
  function observe() {
    if (!demo) return
    demo.advance()
    void client.invalidateQueries({ queryKey: workingQuery(targets[demo.target]).queryKey })
    setObserved(new Date().toLocaleTimeString())
  }
  useEffect(() => {
    if (!live) return
    const poll = () => {
      if (!document.hidden) observe()
    }
    const interval = window.setInterval(poll, 5000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [live])
  const [split, setSplit] = useState(saved.split)
  const [preview, setPreview] = useState(false)
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [width, setWidth] = useState(saved.width)
  const [height, setHeight] = useState(saved.height)
  const [query, setQuery] = useState('')
  const [groups, setGroups] = useState([
    'Branches',
    'Remotes',
    'Tags',
    'Stashes',
    'Worktrees',
    'origin',
    'feature',
    'fix',
  ])
  const [notice, setNotice] = useState('')
  const menu = useMenu()
  const tabBar = useRef<HTMLDivElement>(null)
  const state = pages[active]
  const pins = state.pins
  const setPins = (pins: string[]) => update({ pins })
  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(
          workspaceKey,
          serialize(targets, { tabs, active, pages, width, height, split, hidden }),
        )
      } catch {
        // Keep the current workspace usable in memory.
      }
    }
    const timer = window.setTimeout(persist, 100)
    window.addEventListener('pagehide', persist)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pagehide', persist)
    }
  }, [tabs, active, pages, width, height, split, hidden])
  useEffect(() => {
    if (!panel) return
    const opener = document.activeElement
    const popup = document.querySelector<HTMLElement>('.popup')
    popup?.querySelector<HTMLElement>('input, button:not(.header button):not(:disabled)')?.focus()
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [panel])
  const narrow = size.width < 1000
  const body = size.height - 76
  const graphHeight = Math.max(180, Math.min(body - 200, Math.round(body * height)))
  const navWidth = Math.min(size.width - 720, width)
  const working = useQuery(workingQuery(target))
  const files = working.data ?? {}
  const linked = targets
    .map((item, index) => ({ ...item, index }))
    .filter(
      (item) =>
        item.host === target.host && item.repo === target.repo && item.worktree !== target.worktree,
    )

  const dirty = new Set(
    Object.values(files)
      .flat()
      .map((file) => file.path),
  ).size
  const label = target.host + ' / ' + target.name
  const selected = state.selected[0]
  const disconnected = target.host === demo?.host && offline
  function update(patch: Partial<Page>) {
    setPages((current) =>
      current.map((value, index) => (index === active ? { ...value, ...patch } : value)),
    )
  }
  function open(index: number) {
    if (!tabs.includes(index)) setTabs([...tabs, index])
    setActive(index)
    setPanel('')
    setDrawer(false)
    setPreview(false)
  }
  function openChanges(index: number) {
    open(index)
    setPages((current) =>
      current.map((value, i) => (i === index ? { ...value, view: 'Local Changes' } : value)),
    )
  }
  function close(index: number) {
    const next = tabs.filter((tab) => tab !== index)
    setTabs(next)
    if (index === active) {
      if (next.length) setActive(next.at(-1)!)
      else {
        setQuery('')
        setPanel('Open')
      }
    }
  }
  function select(indices: number[]) {
    update({
      view: 'All Commits',
      selected: indices,
      compareLocal: false,
      parent: 0,
      tab: indices.length > 1 ? 'Changes' : state.tab,
      collapsed: false,
    })
    setDrawer(false)
  }
  function view(name: View) {
    update({ view: name })
    setDrawer(false)
  }
  function show(name: string) {
    setPanel(panel === name ? '' : name)
    setQuery('')
  }
  function find() {
    if (state.view === 'All Commits') {
      update({ mode: 'Message' })
      setDrawer(true)
      setHidden(false)
    }
    const selector = state.view === 'All Commits' ? 'aside .filter input' : 'main .filter input'
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(selector)?.focus())
  }
  async function refresh() {
    setPanel('')
    if (disconnected) setNotice(target.host + ' is offline')
    else {
      if (live) demo?.advance()
      try {
        await client.invalidateQueries({ queryKey: targetKey(target) }, { throwOnError: true })
        if (live) setObserved(new Date().toLocaleTimeString())
        setNotice('Refreshed · ' + label)
      } catch {
        setNotice('Refresh failed · ' + label)
      }
    }
    window.setTimeout(() => setNotice(''), 1800)
  }
  function reveal(ref: Ref) {
    if (ref.group === 'Stashes') {
      update({
        view: 'All Commits',
        selected: [ref.tip],
        tab: 'Changes',
        parent: 0,
        scope: null,
        collapsed: false,
      })
    } else {
      select([ref.tip])
      update({ scope: null })
    }
    setPanel('')
  }
  function toggle(group: string) {
    setGroups(groups.includes(group) ? groups.filter((name) => name !== group) : [...groups, group])
  }
  function reset() {
    setWidth(264)
    setHeight(0.52)
    setHidden(false)
    setSplit(false)
    update({ expanded: false, collapsed: false })
    setPanel('')
  }
  useEffect(() => {
    const resize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  useEffect(() => {
    tabBar.current
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    document.title = target.name + ' · ' + target.host + ' — Forkette'
  }, [active, tabs])
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        if (panel && tabs.length) setPanel('')
        else if (preview) setPreview(false)
        else if (drawer) setDrawer(false)
        else if (state.expanded) update({ expanded: false })
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        show('Open')
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const commands = [
    { name: 'Refresh', run: refresh },
    { name: 'Find', run: find },
    { name: 'All Commits', run: () => view('All Commits') },
    ...(target.bare ? [] : [{ name: 'Local Changes', run: () => view('Local Changes') }]),
    { name: 'Reset layout', run: reset },
  ]
  const results = targets
    .map((item, index) => ({ ...item, index }))
    .filter((item) =>
      (item.host + ' ' + item.name + ' ' + item.branch + ' ' + item.path)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
  const visibleRefs = target.refs.filter((ref) =>
    ref.name.toLowerCase().includes(state.filter.toLowerCase()),
  )
  const search = state.search.toLowerCase()
  const [limit, setLimit] = useState(100)
  useEffect(() => setLimit(100), [active, search, state.mode])
  const searchResult = useQuery(searchQuery(target, state.mode, search))
  const matches = searchResult.data ?? []
  function refContext(event: React.MouseEvent, ref: Ref) {
    menu(event, [
      ['Reveal tip', () => reveal(ref)],
      [
        'Scope history',
        () => {
          reveal(ref)
          update({ scope: ref.tip })
        },
      ],
      target.head >= 0 &&
        target.head !== ref.tip && [
          'Compare with HEAD',
          () => {
            update({ scope: null })
            select([target.head, ref.tip])
          },
        ],
      [
        pins.includes(ref.name) ? 'Unpin' : 'Pin',
        () =>
          setPins(
            pins.includes(ref.name)
              ? pins.filter((name) => name !== ref.name)
              : [...pins, ref.name],
          ),
      ],
      null,
      [ref.group === 'Branches' ? 'Copy Branch Name' : 'Copy Name', () => copy(ref.name)],
    ])
  }
  function refButton(ref: Ref) {
    const current = ref.name === target.branch
    return (
      <button
        key={ref.name}
        className={
          'tree-row ' +
          (state.view === 'All Commits' && selected === ref.tip && current ? 'chosen' : '')
        }
        title={ref.name + ' · ' + target.revision(ref.tip).id}
        aria-current={current ? 'true' : undefined}
        onClick={() => reveal(ref)}
        onContextMenu={(event) => refContext(event, ref)}
      >
        <Icon name={ref.group === 'Tags' ? 'tag' : ref.group === 'Stashes' ? 'stash' : 'branch'} />
        <span className="truncate">{ref.name.split('/').at(-1)}</span>
        {current && <Icon name="check" />}
      </button>
    )
  }
  function group(name: string, content: React.ReactNode) {
    const expanded = !!state.filter || groups.includes(name)
    return (
      <div key={name} className="group">
        <button
          className="tree-row group-title"
          aria-expanded={expanded}
          onClick={() => toggle(name)}
        >
          <Icon name={expanded ? 'down' : 'right'} />
          {name}
        </button>
        {expanded && <div className="children">{content}</div>}
      </div>
    )
  }
  const nav = (
    <aside className={narrow ? 'drawer' : ''} style={{ width: narrow ? 264 : navWidth }}>
      <div className="routes">
        <button
          disabled={target.bare}
          title={target.bare ? 'Bare repository' : ''}
          className={state.view === 'Local Changes' ? 'chosen' : ''}
          onClick={() => view('Local Changes')}
        >
          <Icon name="changes" />
          Local Changes{dirty > 0 && <b className="count">{dirty}</b>}
        </button>
        <button
          className={state.view === 'All Commits' ? 'chosen' : ''}
          onClick={() => view('All Commits')}
        >
          <Icon name="history" />
          All Commits
        </button>
        {target.operation && (
          <button onClick={() => view('Local Changes')}>{target.operation}</button>
        )}
      </div>
      <div className="tabs">
        {['Refs', 'Search'].map((name) => (
          <button
            key={name}
            className={(name === 'Refs') === (state.mode === 'Refs') ? 'active' : ''}
            onClick={() => update({ mode: name === 'Refs' ? 'Refs' : 'Message' })}
          >
            {name}
          </button>
        ))}
      </div>
      {state.mode === 'Refs' ? (
        <>
          <Filter
            value={state.filter}
            update={(filter) => update({ filter })}
            placeholder="Filter refs"
          />
          <div className="scroll tree">
            {linked.length > 0 &&
              !state.filter &&
              group(
                'Worktrees',
                linked.map((item) => (
                  <button
                    key={item.index}
                    className="tree-row"
                    onContextMenu={(e) =>
                      menu(e, [
                        ['Open Worktree', () => open(item.index)],
                        null,
                        ['Copy Repository Path', () => copy(item.path)],
                      ])
                    }
                    onClick={() => open(item.index)}
                  >
                    <Icon name="folder" />
                    {item.path.split(/[\\/]/).at(-1)}
                  </button>
                )),
              )}
            {pins.length > 0 &&
              group('Pinned', visibleRefs.filter((ref) => pins.includes(ref.name)).map(refButton))}
            {['Branches', 'Remotes', 'Tags', 'Stashes', 'Submodules'].map((name) => {
              const list = visibleRefs.filter((ref) => ref.group === name)
              if (state.filter && !list.length) return null
              const folders = new Set(
                list.filter((ref) => ref.name.includes('/')).map((ref) => ref.name.split('/')[0]),
              )
              return group(
                name,
                <>
                  {[...folders]
                    .sort()
                    .map((folder) =>
                      group(
                        folder,
                        list.filter((ref) => ref.name.startsWith(folder + '/')).map(refButton),
                      ),
                    )}
                  {list.filter((ref) => !ref.name.includes('/')).map(refButton)}
                </>,
              )
            })}
          </div>
        </>
      ) : (
        <>
          <Filter
            value={state.search}
            update={(search) => update({ search })}
            placeholder="Search commits"
          />
          <select
            value={state.mode}
            onChange={(event) => update({ mode: searchModes[event.target.selectedIndex] })}
          >
            {searchModes.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <div className="scroll">
            {search && matches.length > 0 && (
              <p className="result-count">{matches.length.toLocaleString()} matches</p>
            )}
            {matches.slice(0, limit).map((index) => (
              <button
                className="result"
                onContextMenu={(event) =>
                  menu(event, [
                    [
                      'Reveal in Forkette',
                      () => {
                        update({ scope: null })
                        select([index])
                      },
                    ],
                    null,
                    ['Copy Commit SHA', () => copy(target.revision(index).id)],
                    ['Copy Subject', () => copy(target.revision(index).subject)],
                  ])
                }
                key={index}
                onClick={() => {
                  update({ scope: null })
                  select([index])
                }}
              >
                {target.revision(index).subject}
                <code>{target.revision(index).id.slice(0, 7)}</code>
              </button>
            ))}
            {limit < matches.length && (
              <button onClick={() => setLimit(limit + 100)}>Show more</button>
            )}
            {(searchResult.isLoading || searchResult.isError) && (
              <ReadState result={searchResult} label="search results" />
            )}
            {search && !matches.length && (searchResult.isSuccess || target.head < 0) && (
              <p className="empty">No matches</p>
            )}
          </div>
        </>
      )}
      <footer>
        <span className={disconnected ? 'dot offline' : 'dot'} />
        {disconnected ? 'Offline' : 'Connected'}
        {live ? (
          <button
            aria-live="polite"
            title="Pause simulated updates"
            onClick={() => setSimulate(false)}
          >
            Live demo · {observed || 'Waiting'}
          </button>
        ) : (
          <span>{target.host}</span>
        )}
      </footer>
    </aside>
  )
  const props = { state, update, target, split, setSplit, preview, setPreview }
  return (
    <>
      <header>
        <div className="toolbar">
          {narrow && <Action icon="menu" label="Navigator" click={() => setDrawer(true)} />}
          <div className="brand" aria-label="Forkette">
            <Icon name="branch" />
          </div>
          <div className="tools">
            <Action icon="open" label="Open" click={() => show('Open')}>
              Open
            </Action>
            <Action icon="refresh" label="Refresh" click={refresh}>
              Refresh
            </Action>
            <Action icon="find" label="Find" click={find}>
              Find
            </Action>
          </div>
          <button className="context" onClick={() => show('Repository')} title={target.path}>
            <Icon name="host" />
            {target.host}
            <span>/</span>
            <strong>{target.name}</strong>
            <Icon name="branch" />
            {target.branch}
            <Icon name="down" />
          </button>
          <div className="tools">
            <Action icon="view" label="View" click={() => show('View')}>
              View
              <Icon name="down" />
            </Action>
            <Action icon="host" label="Hosts" click={() => show('Hosts')}>
              Hosts
              <Icon name="down" />
            </Action>
          </div>
          <Action icon="more" label="More" click={() => show('More')} />
        </div>
        <div className="tab-strip">
          <div className="tab-bar" ref={tabBar}>
            {tabs.map((index) => (
              <div
                key={index}
                className={'repo-tab ' + (index === active ? 'active' : '')}
                title={targets[index].path}
                onContextMenu={(event) =>
                  menu(
                    event,
                    [
                      ['Close', () => close(index)],
                      tabs.length > 1 && [
                        'Close All',
                        () => {
                          setTabs([])
                          setQuery('')
                          setPanel('Open')
                        },
                      ],
                      tabs.length > 1 && [
                        'Close All But This',
                        () => {
                          open(index)
                          setTabs([index])
                        },
                      ],
                      null,
                      ['Copy Repository Path', () => copy(targets[index].path)],
                    ],
                    event.currentTarget.querySelector('button')!,
                  )
                }
                onAuxClick={(event) => {
                  if (event.button === 1) close(index)
                }}
              >
                <button onClick={() => open(index)}>
                  {targets[index].host}
                  <span>/</span>
                  {targets[index].name}
                  {targets[index].tabSuffix ? ' · ' + targets[index].tabSuffix : ''}
                </button>
                {(index === active && working.data ? dirty > 0 : targets[index].dirty) && (
                  <button
                    className="dirty"
                    aria-label="Open Local Changes"
                    onClick={() => openChanges(index)}
                  />
                )}
                <Action
                  icon="close"
                  label={'Close ' + targets[index].host + ' / ' + targets[index].name}
                  click={() => close(index)}
                />
              </div>
            ))}
          </div>
          <Action icon="plus" label="Open repository" click={() => show('Open')} />
          {narrow && (
            <button
              onClick={() => view(state.view === 'All Commits' ? 'Local Changes' : 'All Commits')}
              disabled={target.bare}
            >
              {state.view === 'All Commits' ? 'Local Changes' : 'All Commits'}
            </button>
          )}
        </div>
      </header>
      <div className="body">
        {drawer && narrow && <div className="shade" onClick={() => setDrawer(false)} />}
        {narrow
          ? drawer && nav
          : !hidden && (
              <>
                {nav}
                <Divider
                  axis="x"
                  size={navWidth}
                  min={200}
                  max={Math.min(400, size.width - 720)}
                  update={setWidth}
                  reset={() => setWidth(264)}
                />
              </>
            )}
        <main>
          <FileTools key={active} target={target} state={state} update={update}>
            {disconnected && (
              <div className="banner">{target.host} offline · Showing cached results</div>
            )}
            {working.isError && <ReadState result={working} label="local changes" />}
            {working.isFetching && working.data && (
              <span role="status" className="banner">
                Refreshing…
              </span>
            )}
            {(state.view === 'Local Changes' || state.compareLocal) &&
            !working.data &&
            !target.bare ? (
              working.isError ? null : (
                <ReadState result={working} label="local changes" />
              )
            ) : state.view === 'Local Changes' ? (
              <Review key={active} {...props} files={files} history={() => view('All Commits')} />
            ) : (
              <>
                {!state.expanded && (
                  <div
                    className="graph-area"
                    style={{
                      height: state.collapsed ? 'auto' : graphHeight,
                      flex: state.collapsed || !state.selected.length ? 1 : undefined,
                    }}
                  >
                    <Graph
                      refContext={refContext}
                      key={active}
                      target={target}
                      selected={state.selected}
                      select={select}
                      scope={state.scope}
                      clearScope={() => update({ scope: null })}
                      compareLocal={
                        target.bare
                          ? undefined
                          : (index) =>
                              update({
                                selected: [index],
                                compareLocal: true,
                                tab: 'Changes',
                                collapsed: false,
                              })
                      }
                      inspect={(tab) => update({ tab, compareLocal: false, collapsed: false })}
                      preview={() => update({ expanded: true, collapsed: false })}
                      reveal={(name) => {
                        update({ filter: name, mode: 'Refs' })
                        setHidden(false)
                        setDrawer(true)
                      }}
                    />
                  </div>
                )}
                {state.selected.length > 0 && (
                  <>
                    {!state.expanded && !state.collapsed && (
                      <Divider
                        axis="y"
                        size={graphHeight}
                        min={180}
                        max={body - 200}
                        update={(value) => setHeight(value / body)}
                        reset={() => setHeight(0.52)}
                      />
                    )}
                    <Inspector
                      version={working.dataUpdatedAt}
                      working={files}
                      key={active}
                      {...props}
                      select={select}
                    />
                  </>
                )}
              </>
            )}
          </FileTools>
        </main>
      </div>
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {panel && (
        <div
          className="overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && tabs.length) setPanel('')
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={panel}
            className={'popup ' + panel}
            onKeyDown={dialogKey}
          >
            <div className="header">
              <strong>{panel === 'Open' ? 'Quick Launch' : panel}</strong>
              {tabs.length > 0 && <Action icon="close" label="Close" click={() => setPanel('')} />}
            </div>
            {panel === 'Open' && (
              <>
                <input
                  value={query}
                  placeholder="Search repositories and commands"
                  onChange={(event) => setQuery(event.target.value)}
                />
                <p>Recent repositories</p>
                {results.map((item) => (
                  <button key={item.index} onClick={() => open(item.index)}>
                    <Icon name="host" />
                    {item.host} / {item.name}
                    <span>{item.path}</span>
                  </button>
                ))}
                <p>Commands</p>
                {commands
                  .filter((command) => command.name.toLowerCase().includes(query.toLowerCase()))
                  .map((command) => (
                    <button
                      key={command.name}
                      onClick={() => {
                        setPanel('')
                        command.run()
                      }}
                    >
                      {command.name}
                    </button>
                  ))}
              </>
            )}
            {panel === 'Repository' && (
              <>
                <p>
                  {label} · {target.branch}
                </p>
                <p>{target.path}</p>
                <button onClick={() => navigator.clipboard.writeText(target.path)}>
                  Copy host path
                </button>
              </>
            )}
            {panel === 'Hosts' &&
              [...new Set(targets.map((t) => t.host))].map((host) => (
                <div key={host}>
                  <p>
                    {host} · {offline && host === demo?.host ? 'Offline' : 'Connected'}
                  </p>
                  {targets.map(
                    (item, index) =>
                      item.host === host && (
                        <button key={index} onClick={() => open(index)}>
                          {item.name}
                          <span>{item.path}</span>
                        </button>
                      ),
                  )}
                </div>
              ))}
            {(panel === 'View' || panel === 'More') && (
              <>
                {panel === 'More' && (
                  <>
                    {commands.map((command) => (
                      <button
                        key={command.name}
                        onClick={() => {
                          setPanel('')
                          command.run()
                        }}
                      >
                        {command.name}
                      </button>
                    ))}
                    <button onClick={() => show('Hosts')}>Hosts</button>
                  </>
                )}
                <button
                  onClick={() => {
                    setHidden(!hidden)
                    setPanel('')
                  }}
                >
                  {hidden ? 'Show' : 'Hide'} navigator
                </button>
                <button
                  onClick={() => {
                    setSplit(!split)
                    setPanel('')
                  }}
                >
                  {split ? 'Unified' : 'Split'} diff
                </button>
                <button onClick={reset}>Reset layout</button>
                {demo && <button onClick={() => show('Scenarios')}>Mock scenarios</button>}
              </>
            )}
            {demo && panel === 'Scenarios' && (
              <>
                <button
                  onClick={() => {
                    if (!simulate) {
                      demo.reset()
                      observe()
                      openChanges(demo.target)
                    }
                    setSimulate(!simulate)
                    setPanel('')
                  }}
                >
                  {simulate ? 'Pause simulated updates' : 'Simulate live agent edits'}
                </button>
                {demo.actions.map((action) => (
                  <button
                    key={action.name}
                    onClick={() => {
                      setSimulate(false)
                      action.run()
                      void client.invalidateQueries({
                        queryKey: workingQuery(targets[demo.target]).queryKey,
                      })
                      openChanges(demo.target)
                    }}
                  >
                    {action.name}
                  </button>
                ))}
                <button
                  onClick={() => {
                    setOffline(!offline)
                    setPanel('')
                  }}
                >
                  {offline ? 'Reconnect' : 'Disconnect'} {demo.host}
                </button>
                <button
                  onClick={() => {
                    setSimulate(false)
                    demo.reset()
                    setOffline(false)
                    setPages(targets.map(page))
                    void client.invalidateQueries({
                      queryKey: workingQuery(targets[demo.target]).queryKey,
                    })
                    reset()
                  }}
                >
                  Reset scenarios
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </>
  )
}
