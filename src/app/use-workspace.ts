import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Checkout as RegisteredCheckout, Host } from '@repoperch/contracts'
import { useStatusMessage } from '@/components/ReadState'
import { useGravatarPreference } from '@/components/AuthorAvatar'
import { demoGraph } from '@/data/clones'
import { checkoutFeatures } from '@/data/live'
import { identity, type AnyCheckout, type Provider, type Ref } from '@/data/model'
import { historyQuery, snapshotQuery, workingQuery } from '@/data/queries'
import { initialWorkspace, serialize } from './workspace-state'
import { page, type Page } from '@/lib/page'
import { useClones } from '@/features/clones/use-clones'
import type { DiffControls } from '@/features/diff/types'
import type { HistoryPosition } from '@/features/history/types'
import { useCommitSearch } from '@/features/search/Search'
import { useReferences } from '@/features/navigation/References'
import { workspaceKey, type Account } from '@/features/session/Session'
import type { Navigation } from './use-inventory'
import { useCheckoutRefresh } from './use-checkout-refresh'
import { useDemo } from './use-demo'

type View = Page['view']
export type WorkspaceState = ReturnType<typeof useWorkspace>
export type WorkspaceProps = Navigation & {
  add: (item: RegisteredCheckout) => Promise<void>
  provider: Provider<AnyCheckout>
  targets: AnyCheckout[]
  namespace: string
  account?: Account
  hosts?: Host[]
  openHosts?: () => void
  standalone: boolean
  browseFolders?: () => void
  managerSelection: number
}
export function useWorkspace({
  add,
  provider,
  targets,
  route,
  navigate,
  namespace,
  account,
  hosts,
  openHosts,
  standalone,
  browseFolders,
  managerSelection,
}: WorkspaceProps) {
  const storageKey = workspaceKey(namespace)
  const gravatar = useGravatarPreference(storageKey)
  const [saved] = useState(() =>
    initialWorkspace(targets, provider.defaults ?? (account ? [] : [0]), storageKey),
  )
  const ids = useMemo(() => targets.map(identity), [targets])
  const client = useQueryClient()
  const [tabIds, setTabIds] = useState(() => saved.tabs.map((index) => ids[index]))
  const [recent, setRecent] = useState(() => saved.recent ?? tabIds)
  const recentIndices = recent.map((id) => ids.indexOf(id)).filter((index) => index >= 0)
  const tabs = tabIds.map((id) => ids.indexOf(id)).filter((index) => index >= 0)
  const setTabs = (next: number[]) => setTabIds(next.map((index) => ids[index]))
  const requested = route ? ids.indexOf(identity(route)) : -1
  const [activeId, setActiveId] = useState(ids[saved.active])
  const active =
    requested >= 0
      ? requested
      : Math.max(0, tabs.includes(ids.indexOf(activeId)) ? ids.indexOf(activeId) : (tabs[0] ?? 0))
  const current = targets[active]
  const agent = hosts?.find((host) => host.id === current.host)
  // A reconnected agent may have upgraded while its checkout stayed open.
  const capabilities = agent?.online ? agent.capabilities : undefined
  const target = useMemo(() => {
    if (!current.live || !capabilities) return current
    const features = checkoutFeatures(capabilities)
    const keys = Object.keys(features) as (keyof typeof features)[]
    return keys.every((key) => features[key] === current[key])
      ? current
      : { ...current, ...features }
  }, [current, capabilities])
  const checkoutKey = ids[active]
  const unavailable = !!route && requested < 0
  const visible = !unavailable && (requested >= 0 || tabs.length > 0)
  const hostFor = (id: string) => hosts?.find((host) => host.id === id)
  const hostName = (id: string) =>
    hostFor(id)?.name ?? (standalone && id === 'local' ? 'Local' : id)
  const hostOffline = (id: string) => hostFor(id)?.online === false
  const setActive = (i: number) => navigate(targets[i])
  useEffect(() => {
    if (requested >= 0) {
      setRecent((current) =>
        current[0] === checkoutKey
          ? current
          : [checkoutKey, ...current.filter((key) => key !== checkoutKey)],
      )
      setActiveId(checkoutKey)
      setTabIds((current) => {
        if (current.includes(checkoutKey)) return current
        const previous = targets[ids.indexOf(activeId)]
        const index = current.indexOf(activeId)
        if (index < 0 || previous?.host !== target.host || previous.repo !== target.repo)
          return [...current, checkoutKey]
        return [...current.slice(0, index + 1), checkoutKey, ...current.slice(index + 1)]
      })
      setPanel((current) => (current === 'Open' ? '' : current))
    } else if (unavailable && standalone && tabIds.includes(identity(route))) {
      const next = tabs.at(-1)
      navigate(next === undefined ? undefined : targets[next], true)
    } else if (unavailable && !account && !standalone) {
      setPanel((current) => current || 'Open')
    } else if (!unavailable && tabs.length) {
      navigate(target, true)
    }
    // Only reconcile navigation. Closing a tab changes the list before the router
    // publishes its next URL, so reacting to tab count would reopen the old URL.
  }, [requested, checkoutKey, unavailable])
  const [pagesById, setPagesById] = useState(() =>
    Object.fromEntries(
      saved.pages.map((state, index) => [
        ids[index],
        { state, generation: targets[index].generation },
      ]),
    ),
  )
  const positions = useRef(new Map<string, HistoryPosition>())
  const diffPositions = useRef(new Map<string, NonNullable<DiffControls['diffScroll']>>())
  const positionKey = JSON.stringify([checkoutKey, target.generation])
  useEffect(() => {
    const known = new Set(ids)
    setTabIds((old) => (old.every((id) => known.has(id)) ? old : old.filter((id) => known.has(id))))
    setPagesById((old) =>
      Object.keys(old).every((id) => known.has(id))
        ? old
        : Object.fromEntries(Object.entries(old).filter(([id]) => known.has(id))),
    )
    const present = new Set(
      targets.map((item) => JSON.stringify([identity(item), item.generation])),
    )
    for (const id of positions.current.keys()) if (!present.has(id)) positions.current.delete(id)
    for (const id of diffPositions.current.keys())
      if (!present.has(id)) diffPositions.current.delete(id)
  }, [ids, targets])
  const pages = useMemo(
    () =>
      targets.map((item, index) =>
        pagesById[ids[index]]?.generation === item.generation
          ? pagesById[ids[index]].state
          : page(item),
      ),
    [targets, ids, pagesById],
  )
  const [panel, setPanel] = useState('')
  const [drawer, setDrawer] = useState(false)
  const [hidden, setHidden] = useState(saved.hidden)

  const {
    demo,
    live,
    offline,
    setOffline,
    simulate,
    setSimulate,
    observed,
    observe,
    recordUpdate,
  } = useDemo(provider, targets, active)

  const [split, setSplit] = useState(saved.split)
  const [preview, setPreview] = useState(false)
  const [size, setSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  })
  const [width, setWidth] = useState(saved.width)
  const [height, setHeight] = useState(saved.height)
  const state = pages[active]
  const historyPosition = positions.current.get(positionKey) ?? {
    top: state.historyScroll?.top ?? 0,
    left: state.historyScroll?.left ?? 0,
    trail: [],
    renewal: 0,
  }
  positions.current.set(positionKey, historyPosition)
  const diffScroll =
    diffPositions.current.get(positionKey) ?? new Map(Object.entries(state.diffScroll ?? {}))
  diffPositions.current.set(positionKey, diffScroll)
  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(
          storageKey,
          serialize(targets, {
            tabs,
            recent: recent.filter((id) => ids.includes(id)),
            active,
            pages: pages.map((value, index) => {
              const key = JSON.stringify([ids[index], targets[index].generation])
              const history = positions.current.get(key)
              const diff = diffPositions.current.get(key)
              return {
                ...value,
                historyScroll: history
                  ? { top: history.top, left: history.left }
                  : value.historyScroll,
                diffScroll: diff ? Object.fromEntries(diff) : value.diffScroll,
              }
            }),
            width,
            height,
            split,
            hidden,
          }),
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
  }, [tabIds, recent, active, pages, width, height, split, hidden, targets])
  const narrow = size.width < 1000
  // The toolbar, tab strip and workspace status bar are outside the split panes.
  const body = size.height - 56 - 44 - 30
  const graphHeight = Math.max(180, Math.min(body - 200, Math.round(body * height)))
  const navWidth = Math.min(size.width - 720, width)
  const demoWorking = useQuery(workingQuery(target))
  const snapshot = useQuery({
    ...snapshotQuery(target),
    enabled: visible && target.live && !target.bare && !hostOffline(target.host),
  })
  const working = target.live ? snapshot : demoWorking
  const showWorking = state.view === 'Local Changes' || (!target.live && !!state.compareLocal)
  const files = (target.live ? snapshot.data?.files : demoWorking.data) ?? {}
  const status = snapshot.data?.status
  const head = status?.head
  const branch = !target.live
    ? target.branch
    : target.bare
      ? 'Bare repository'
      : !head
        ? 'HEAD'
        : head.kind === 'detached'
          ? 'Detached · ' + head.oid.slice(0, 12)
          : head.branch + (head.kind === 'unborn' ? ' · First commit' : '')
  const operation = target.live ? status?.operation : target.operation
  const dirty =
    status?.counts.distinct ??
    new Set(
      Object.values(files)
        .flat()
        .map((file) => file.path),
    ).size
  const label = hostName(target.host) + ' / ' + target.name
  const disconnected = hostOffline(target.host) || (target.host === demo?.host && offline)

  const { notify, message } = useStatusMessage(checkoutKey)
  const { events, refresh, refreshing, manualHistoryRefresh } = useCheckoutRefresh({
    notify,
    target,
    visible,
    namespace,
    disconnected,
    showWorking,
    label,
    hostName,
    closePanel: () => setPanel(''),
    simulation: live && demo ? { advance: () => demo.advance(), recordUpdate } : undefined,
  })

  function updateAt(index: number, patch: Partial<Page>) {
    const id = ids[index]
    const item = targets[index]
    setPagesById((current) => ({
      ...current,
      [id]: {
        generation: item.generation,
        state: {
          ...(current[id]?.generation === item.generation ? current[id].state : page(item)),
          ...patch,
        },
      },
    }))
  }
  function update(patch: Partial<Page>) {
    updateAt(active, patch)
  }
  const [referenceVisit, setReferenceVisit] = useState(0)
  function revealCommit(oid: string, generation?: string, stash = false) {
    if (!target.live) return
    const { queryKey } = historyQuery(target)
    const cached = client.getQueryData(queryKey)
    if (generation && cached && cached.pages[0].generation !== generation)
      client.removeQueries({ queryKey, exact: true })
    positions.current.delete(positionKey)
    setReferenceVisit((n) => n + 1)
    view('All Commits')
    setPreview(false)
    update({
      historyOid: oid,
      historyScroll: undefined,
      historyPath: undefined,
      historySelection: undefined,
      comparison: undefined,
      parent: stash ? 0 : 'all',
      collapsed: false,
      expanded: false,
      compareLocal: false,
      stashOid: stash ? oid : undefined,
      tab: stash ? 'Changes' : 'Commit',
    })
  }
  const clones = useClones({
    current: target,
    checkouts: targets,
    namespace,
    account,
    hostName,
    direct: requested >= 0,
    noTabs: !visible && !unavailable,
    online: (id) => !hostOffline(id) && !(id === demo?.host && offline),
    focus: (item) => open(ids.indexOf(identity(item))),
    open: (item, oid) => {
      const index = ids.indexOf(identity(item))
      if (index < 0) return
      open(index)
      if (!oid) return
      const patch: Partial<Page> = {
        view: 'All Commits',
        initialized: true,
        collapsed: false,
        expanded: false,
        parent: 'all',
        scope: null,
        tab: 'Changes',
        compareLocal: false,
        historyPath: undefined,
      }
      if (item.live) {
        positions.current.delete(JSON.stringify([ids[index], item.generation]))
        updateAt(index, {
          ...patch,
          historyOid: oid,
          historySelection: undefined,
          comparison: undefined,
          stashOid: undefined,
          historyScroll: undefined,
        })
      } else {
        const side = clones.props.pair?.findIndex((x) => identity(x) === identity(item))
        const branch = side === 0 || side === 1 ? clones.props.branches[side] : ''
        const selected = demoGraph(item, branch).nodes.get(oid)
        if (selected !== undefined) updateAt(index, { ...patch, selected: [selected] })
      }
    },
  })
  const overview = clones.view === 'overview'
  const comparing = clones.view === 'compare'
  function comparisonRevisions() {
    const first = target.live
      ? client.getQueryData(historyQuery(target).queryKey)?.pages[0]
      : undefined
    const head = first?.head && first.head.kind !== 'unborn' ? first.head.oid : undefined
    const selected =
      state.view === 'All Commits' &&
      !state.stashOid &&
      !state.comparison &&
      !state.historySelection &&
      !state.compareLocal
        ? (state.historyOid ??
          first?.items.find((row) => row.oid === head)?.oid ??
          first?.items[0]?.oid)
        : undefined
    return { head, selected }
  }
  function compareRef(
    base: string,
    tip: string,
    mode: NonNullable<Page['comparison']>['mode'],
    generation?: string,
  ) {
    if (!target.live || !target.compareEnabled || base === tip) return
    revealCommit(tip, generation)
    update({ comparison: { base, tip, mode }, tab: 'Changes' })
  }
  const searchable = target.live && hostFor(target.host)?.capabilities.includes('search')
  const canFind =
    visible &&
    !overview &&
    !comparing &&
    (!target.live || state.view !== 'All Commits' || searchable)
  const commitSearch = useCommitSearch(
    visible && !overview && target.live && searchable ? target : undefined,
    ids,
    disconnected,
    (oid, generation, automatic) => {
      revealCommit(oid, generation)
      if (automatic && narrow && drawer) setDrawer(true)
    },
  )
  useLayoutEffect(() => {
    if (!managerSelection) return
    clones.exit()
    setPanel('')
    setDrawer(false)
    setPreview(false)
  }, [managerSelection])
  useEffect(() => {
    if (standalone && unavailable && tabIds.includes(identity(route))) clones.exit()
  }, [standalone, unavailable, route, tabIds])
  function open(index: number) {
    if (index < 0) return
    clones.exit()
    if (!tabs.includes(index)) setTabs([...tabs, index])
    setActive(index)
    setPanel('')
    setDrawer(false)
    setPreview(false)
  }
  function openChanges(index: number) {
    open(index)
    updateAt(index, { view: 'Local Changes', initialized: true })
  }
  function closeAll() {
    setTabs([])
    setPanel('')
    setDrawer(false)
    setPreview(false)
    clones.props.overview()
    navigate(undefined, true)
  }
  function close(index: number) {
    if (tabs.length === 1) return closeAll()
    if (index === active && comparing) clones.exit()
    const next = tabs.filter((tab) => tab !== index)
    setTabs(next)
    if (index === active) {
      const survivor = recentIndices.find((i) => next.includes(i)) ?? next.at(-1)!
      navigate(targets[survivor], true)
    }
  }
  function select(indices: number[]) {
    clones.exit()
    update({
      view: 'All Commits',
      selected: indices,
      compareLocal: false,
      parent: 'all',
      tab: indices.length > 1 ? 'Changes' : state.tab,
      collapsed: false,
    })
    setDrawer(false)
  }
  function view(name: View) {
    clones.exit()
    if (state.view !== name) setPreview(false)
    update({
      view: name,
      initialized: true,
      ...(name === 'All Commits' && state.stashOid
        ? {
            stashOid: undefined,
            historyOid: undefined,
            historyPath: undefined,
            historySelection: undefined,
            comparison: undefined,
            parent: 'all',
          }
        : {}),
    })
    setDrawer(false)
  }
  function show(name: string) {
    setPanel(panel === name ? '' : name)
  }
  function find() {
    if (!canFind) return
    if (state.view === 'All Commits') {
      if (target.live) commitSearch.update({ open: true })
      else update({ mode: 'Message' })
      setDrawer(true)
      setHidden(false)
    }
    const selector = state.view === 'All Commits' ? 'aside .filter input' : 'main .filter input'
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(selector)?.focus())
  }
  function reveal(ref: Ref) {
    clones.exit()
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

  const references = useReferences({ target, active, state, update, select, reveal })
  return {
    add,
    targets,
    hosts,
    account,
    standalone,
    openHosts,
    browseFolders,
    references,
    active,
    ids,
    tabs,
    tabIds,
    setTabs,
    recentIndices,
    checkoutKey,
    target,
    visible,
    unavailable,
    hostName,
    hostOffline,
    disconnected,
    clones,
    overview,
    comparing,
    open,
    openChanges,
    close,
    closeAll,
    view,
    select,
    reveal,
    revealCommit,
    compareRef,
    comparisonRevisions,
    referenceVisit,
    state,
    update,
    reset,
    historyPosition,
    diffScroll,
    setPagesById,
    panel,
    setPanel,
    show,
    drawer,
    setDrawer,
    hidden,
    setHidden,
    narrow,
    navWidth,
    size,
    setWidth,
    graphHeight,
    body,
    setHeight,
    split,
    setSplit,
    preview,
    setPreview,
    demo,
    live,
    offline,
    setOffline,
    simulate,
    setSimulate,
    observed,
    observe,
    working,
    status,
    head,
    branch,
    operation,
    files,
    dirty,
    showWorking,
    events,
    refresh,
    refreshing,
    notify,
    message,
    manualHistoryRefresh,
    searchable,
    canFind,
    find,
    commitSearch,
    gravatar,
  }
}
