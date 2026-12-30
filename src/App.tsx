import { pruneLocalClones, useClones } from './useClones'
import { demoGraph } from './data/clones'
import { CloneGroupsDialog } from './CloneGroups'
import { CloneMenu, CompareClones, Repositories } from './CloneViews'
import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  FlaskConical,
  FolderGit2,
  GitCompareArrows,
  GitFork,
  PanelsTopLeft,
  Pause,
  Play,
  RotateCcw,
  Unplug,
  UserRound,
} from 'lucide-react'
import type {
  Checkout as RegisteredCheckout,
  Host,
  InvalidationArea,
  Target,
} from '@forkette/contracts'
import { useMenu, copy } from './Menu'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { toast } from 'sonner'
import { NativeSelect } from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Action, Divider, Filter, Icon, type Symbol as IconName } from './controls'
import { Graph } from './Graph'
import { Navigator } from './Navigator'
import { CommitSearch, useCommitSearch } from './Search'
import { RepositoryStatistics } from './RepositoryStatistics'
import { History, type HistoryPosition } from './History'
import { useGravatarPreference } from './AuthorAvatar'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  identity,
  type AnyCheckout,
  type LiveCheckout,
  type Provider,
  type Ref,
} from './data/model'
import {
  historyHeadQuery,
  historyQuery,
  workingQuery,
  snapshotQuery,
  searchQuery,
  targetKey,
} from './data/queries'
import { useCheckoutEvents } from './data/events'
import { initialWorkspace, page, searchModes, serialize, type Page } from './workspace'
import { ReadState, EmptyInventory } from './ReadState'
import { FileTools } from './Timeline'
import { Inspector, Review } from './Review'
import { checkout, checkoutFeatures, readHosts } from './data/live'
import { CheckoutRows, HostsDialog, HostStatus } from './Hosts'
import { workspaceKey, type Account } from './Session'
import './style.css'

const panelControls = 'input, button:not(.header button):not(:disabled)'

function initialPanelControl(panel: string) {
  return panel === 'Open' || panel === 'Repository Statistics' ? 'input' : panelControls
}

function dialogKey(event: ReactKeyboardEvent<HTMLElement>) {
  const choices = [...event.currentTarget.querySelectorAll<HTMLElement>(panelControls)]
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const index = choices.indexOf(document.activeElement as HTMLElement)
    const direction = event.key === 'ArrowDown' ? 1 : -1
    choices[(index + direction + choices.length) % choices.length]?.focus()
  }
}

type View = Page['view']
type Navigation = {
  route?: Target
  navigate: (target?: Target, replace?: boolean) => void
}

const inventoryNotice = 'forkette.inventory-notice'
const launchShortcut = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'

function BrowseFoldersAction({ browse }: { browse: () => void }) {
  return (
    <div className="quick-launch-actions">
      <Button variant="secondary" onClick={browse}>
        <Icon name="folder" /> Browse folders
      </Button>
    </div>
  )
}

export function App({
  provider,
  account,
  ...navigation
}: Navigation & { provider: Provider<AnyCheckout>; account?: Account }) {
  const namespace = account ? 'lan.' + account.userId : provider.namespace
  const standalone = !account && provider.namespace === 'live'
  const canManage = !!account || standalone
  const managerLabel = standalone ? 'Manage local repositories' : 'Hosts'
  const inventory = ['inventory', namespace]
  const client = useQueryClient()
  const [manager, setManager] = useState<'manage' | 'browse'>()
  const [managerSelection, setManagerSelection] = useState(0)
  const [launchOpen, setLaunchOpen] = useState(false)
  const launchOpener = useRef<HTMLButtonElement>(null)
  const hosts = useQuery({
    queryKey: ['hosts', namespace],
    queryFn: canManage ? ({ signal }) => readHosts(signal) : skipToken,
    refetchInterval: account ? 8000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: account ? 'always' : false,
  })
  const result = useQuery({
    queryKey: inventory,
    queryFn: ({ signal }) => provider.inventory(signal),
    refetchInterval: canManage ? 8000 : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: canManage ? 'always' : false,
  })
  const previous = useRef<AnyCheckout[]>([])

  function purge(items: AnyCheckout[]) {
    for (const item of items) {
      void client.cancelQueries({ queryKey: ['checkout', identity(item)] })
      client.removeQueries({ queryKey: ['checkout', identity(item)] })
    }
  }

  useEffect(() => {
    if (!result.data) return
    const visible = new Set(result.data.map(identity))
    purge(previous.current.filter((item) => !visible.has(identity(item))))
    if (standalone) pruneLocalClones(client, namespace, result.data)
    if (canManage && !result.data.length && previous.current.length) {
      if (standalone && navigation.route) {
        const key = identity(navigation.route)
        if (previous.current.some((item) => identity(item) === key))
          navigation.navigate(undefined, true)
      }
      try {
        localStorage.removeItem(workspaceKey(namespace))
      } catch {
        // Ignore unavailable storage.
      }
    }
    previous.current = result.data
  }, [result.data])

  useEffect(() => {
    if (!canManage) return
    const reconcile = (event: StorageEvent) => {
      if (event.key === inventoryNotice) {
        void client.invalidateQueries({
          queryKey: ['clone-groups', namespace],
        })
        void result.refetch()
        if (account) void hosts.refetch()
      }
    }
    window.addEventListener('storage', reconcile)
    return () => window.removeEventListener('storage', reconcile)
  }, [namespace, canManage])

  function publishInventory() {
    if (account) void client.invalidateQueries({ queryKey: ['clone-groups', namespace] })
    void result.refetch()
    if (account) void hosts.refetch()
    try {
      localStorage.setItem(inventoryNotice, crypto.randomUUID())
    } catch {
      // Other tabs continue polling.
    }
  }

  async function add(item: RegisteredCheckout) {
    const capabilities = hosts.data?.find((host) => host.id === item.target.host)?.capabilities
    await client.cancelQueries({ queryKey: inventory })
    client.setQueryData<AnyCheckout[]>(inventory, (current = []) =>
      current.some((entry) => identity(entry) === identity(item.target))
        ? current
        : [...current, checkout(item, capabilities)],
    )
    openManagedCheckout(item.target)
    publishInventory()
  }

  function openManagedCheckout(target: Target) {
    setManagerSelection((selection) => selection + 1)
    navigation.navigate(target)
    setManager(undefined)
  }

  async function remove(target: Target | string) {
    const matches = (item: AnyCheckout) =>
      typeof target === 'string' ? item.host === target : identity(item) === identity(target)
    await client.cancelQueries({ queryKey: inventory })
    if (typeof target === 'string') {
      await client.cancelQueries({ queryKey: ['hosts', namespace] })
      client.setQueryData<Host[]>(['hosts', namespace], (current) =>
        current?.filter((host) => host.id !== target),
      )
    }
    const cached = client.getQueryData<AnyCheckout[]>(inventory)
    purge(cached?.filter(matches) ?? [])
    client.setQueryData<AnyCheckout[]>(inventory, (current) =>
      current?.filter((item) => !matches(item)),
    )
    publishInventory()
  }

  function showManager(page: 'manage' | 'browse') {
    setLaunchOpen(false)
    setManager(page)
  }
  const openHosts = canManage ? () => showManager('manage') : undefined
  const browseFolders = canManage ? () => showManager('browse') : undefined
  const empty = result.data?.length === 0
  useEffect(() => {
    if (!empty || !canManage) return
    document.title = 'Forkette'
    const keys = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !manager && launchShortcut(event)) {
        event.preventDefault()
        setLaunchOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [empty, canManage, manager])
  return (
    <>
      {empty && openHosts && (
        <header>
          <div className="toolbar">
            <div className="brand">
              <GitFork aria-hidden size={20} strokeWidth={2.2} />
              Forkette
            </div>
            <div className="tools empty-tools">
              <Button ref={launchOpener} aria-label="Open" onClick={() => setLaunchOpen(true)}>
                <Icon name="open" /> Open
              </Button>
              <Action icon={standalone ? 'folder' : 'host'} label={managerLabel} click={openHosts}>
                {standalone ? 'Local repositories' : 'Hosts'}
              </Action>
            </div>
          </div>
        </header>
      )}
      {(!result.data || result.isError) && <ReadState result={result} label="repositories" />}
      {result.data &&
        (empty ? (
          !result.isError && (
            <>
              {navigation.route && canManage && (
                <p className="banner" role="status">
                  This checkout is no longer registered.
                </p>
              )}
              <EmptyInventory refresh={() => void result.refetch()} browse={browseFolders} />
            </>
          )
        ) : (
          <Workspace
            {...navigation}
            add={add}
            provider={provider}
            targets={result.data}
            {...{
              namespace,
              account,
              openHosts,
              standalone,
              browseFolders,
              managerSelection,
            }}
            hosts={hosts.data}
          />
        ))}
      {launchOpen && empty && canManage && (
        <Dialog open onOpenChange={setLaunchOpen}>
          <DialogContent
            className="popup Open"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              const button = document.querySelector<HTMLButtonElement>(
                '.quick-launch-actions button',
              )
              if (button) {
                event.preventDefault()
                button.focus()
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (!manager && document.activeElement === document.body)
                launchOpener.current?.focus()
            }}
          >
            <div className="header">
              <DialogTitle className="lan-title">Quick Launch</DialogTitle>
              <DialogClose asChild>
                <Button aria-label="Close">
                  <Icon name="close" />
                </Button>
              </DialogClose>
            </div>
            <p>No repositories available</p>
            {browseFolders && <BrowseFoldersAction browse={browseFolders} />}
          </DialogContent>
        </Dialog>
      )}
      {manager && canManage && (
        <HostsDialog
          {...(account
            ? { account, hosts, start: manager, preferredHost: navigation.route?.host }
            : { start: manager })}
          {...{ add, remove }}
          checkouts={result.data ?? []}
          close={() => setManager(undefined)}
          open={openManagedCheckout}
        />
      )}
    </>
  )
}

// Background tabs need the dirty indicator, but no event stream or diff reads.
function BackgroundChanges({ target, open }: { target: LiveCheckout; open: () => void }) {
  const { data: count } = useQuery({
    ...snapshotQuery(target),
    select: (snapshot) => snapshot.status.counts.distinct,
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  })
  return count ? <button className="dirty" aria-label="Open Local Changes" onClick={open} /> : null
}

function Workspace({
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
}: Navigation & {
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
}) {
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
    return keys.every((key) => features[key] === current[key]) ? current : { ...current, ...features }
  }, [current, capabilities])
  function tabName(item: AnyCheckout) {
    const peers = targets.filter((t) => t.host === item.host && t.name === item.name)
    if (!item.live || peers.length < 2)
      return item.tabSuffix ? item.name + ' · ' + item.tabSuffix : item.name
    if (
      !item.linked &&
      peers.every(
        (other) => other === item || (other.live && other.linked && other.repo === item.repo),
      )
    )
      return item.name
    const parts = item.path.split(/[\\/]/)
    for (let depth = 2; depth <= parts.length; depth++) {
      const suffix = parts.slice(-depth, -1).join('/')
      if (
        !peers.some(
          (t) => t !== item && t.path.split(/[\\/]/).slice(-depth, -1).join('/') === suffix,
        )
      )
        return item.name + ' (' + suffix + ')'
    }
    return item.name
  }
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
  const diffPositions = useRef(
    new Map<string, NonNullable<Parameters<typeof Review>[0]['diffScroll']>>(),
  )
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
  const [manualHistoryRefresh, setManualHistoryRefresh] = useState<{
    key: string
    time: number
  }>()
  const [panel, setPanel] = useState('')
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
    void client.invalidateQueries({
      queryKey: workingQuery(targets[demo.target]).queryKey,
    })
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
  const [size, setSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  })
  const [width, setWidth] = useState(saved.width)
  const [height, setHeight] = useState(saved.height)
  const [query, setQuery] = useState('')
  const [launchValue, setLaunchValue] = useState('')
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
  const menu = useMenu()
  const tabBar = useRef<HTMLDivElement>(null)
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
  const pins = state.pins
  const setPins = (pins: string[]) => update({ pins })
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
  const panelContent = useRef<HTMLDivElement>(null)
  const panelOpener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (panel)
      panelContent.current
        ?.querySelector<HTMLElement>(initialPanelControl(panel))
        ?.focus()
  }, [panel])
  const narrow = size.width < 1000
  const body = size.height - 100
  const graphHeight = Math.max(180, Math.min(body - 200, Math.round(body * height)))
  const navWidth = Math.min(size.width - 720, width)
  const demoWorking = useQuery(workingQuery(target))
  const snapshot = useQuery({
    ...snapshotQuery(target),
    enabled: visible && target.live && !target.bare && !hostOffline(target.host),
  })
  const subscription = useMemo(
    () => (visible && target.live ? target : undefined),
    [checkoutKey, target.generation, visible],
  )
  const events = useCheckoutEvents(subscription, (areas, checkout, signal) =>
    reconcile(checkout, areas, signal),
  )
  const working = target.live ? snapshot : demoWorking
  const showWorking = state.view === 'Local Changes' || (!target.live && state.compareLocal)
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
  const linked = targets
    .map((item, index) => ({ ...item, index }))
    .filter(
      (item) =>
        item.host === target.host && item.repo === target.repo && item.worktree !== target.worktree,
    )

  const dirty =
    status?.counts.distinct ??
    new Set(
      Object.values(files)
        .flat()
        .map((file) => file.path),
    ).size
  const label = hostName(target.host) + ' / ' + target.name
  const selected = state.selected[0]
  const disconnected = hostOffline(target.host) || (target.host === demo?.host && offline)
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
    setQuery('')
    setLaunchValue('')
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
  async function reconcile(
    checkout: LiveCheckout,
    areas: InvalidationArea[],
    signal?: AbortSignal,
  ) {
    void client.invalidateQueries({
      queryKey: [...targetKey(checkout), 'clones'],
    })
    const refs = areas.includes('refs') || areas.includes('resync')
    if (refs)
      void client.invalidateQueries({
        queryKey: [...targetKey(checkout), 'statistics'],
        refetchType: 'active',
      })
    if (refs || areas.includes('paths'))
      void client.invalidateQueries({
        queryKey: [...targetKey(checkout), 'navigator'],
      })
    const local = async () => {
      if (checkout.bare) return
      const query = snapshotQuery(checkout)
      const before = client.getQueryData(query.queryKey)?.status.snapshot
      await client.invalidateQueries(
        { queryKey: query.queryKey },
        { throwOnError: true, cancelRefetch: false },
      )
      if (signal?.aborted) return
      const after = client.getQueryData(query.queryKey)?.status.snapshot
      if (after && after === before) {
        await client.invalidateQueries(
          { queryKey: [...targetKey(checkout), 'diff', after] },
          { throwOnError: true, cancelRefetch: false },
        )
      }
    }
    const history = historyQuery(checkout)
    const probe = historyHeadQuery(checkout)
    const reads: Promise<unknown>[] = [local()]
    if (refs && client.getQueryData(history.queryKey)) {
      reads.push(
        client.fetchQuery({
          ...probe,
          queryFn: ({ signal: querySignal }) =>
            checkout.history(null, signal ? AbortSignal.any([signal, querySignal]) : querySignal),
        }),
      )
    }
    const result = await Promise.allSettled(reads)
    const failure = result.find((read) => read.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  async function refresh() {
    setPanel('')
    if (disconnected) toast.warning(hostName(target.host) + ' is offline')
    else {
      if (live) demo?.advance()
      try {
        if (target.live) {
          const inventory = ['inventory', namespace]
          await client.invalidateQueries({ queryKey: inventory }, { throwOnError: true })
          const updated = client.getQueryData<AnyCheckout[]>(inventory)
          if (!updated?.some((item) => identity(item) === identity(target))) return
          await reconcile(target, ['resync'])
          setManualHistoryRefresh({ key: checkoutKey, time: Date.now() })
        } else {
          await client.invalidateQueries({ queryKey: targetKey(target) }, { throwOnError: true })
        }
        if (live) setObserved(new Date().toLocaleTimeString())
        toast.success('Refreshed · ' + label)
      } catch {
        toast.error('Refresh failed · ' + label)
      }
    }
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
    document.title = overview
      ? 'Repositories — Forkette'
      : visible
        ? target.name + ' · ' + hostName(target.host) + ' — Forkette'
        : 'Forkette'
  }, [checkoutKey, tabIds, hosts, visible, overview])
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        document.querySelector('[data-slot="sheet-content"]') ||
        document.querySelector(
          '[data-slot="dialog-content"]:not(.popup)[data-state="open"], .lan-popup[data-state="open"]',
        )
      )
        return
      if (event.key === 'Escape' && !panel) {
        if (preview) setPreview(false)
        else if (searchable && commitSearch.session.open && !narrow && !hidden)
          commitSearch.update({ open: false })
        else if (drawer) setDrawer(false)
        else if (state.expanded) update({ expanded: false })
      }
      if (launchShortcut(event)) {
        event.preventDefault()
        show('Open')
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'f' &&
        !panel &&
        canFind
      ) {
        event.preventDefault()
        find()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const commands: { name: string; icon: IconName; run: () => void }[] = !visible
    ? []
    : [
        { name: 'Repositories', icon: 'folder', run: clones.props.overview },
        { name: 'Compare clones', icon: 'swap', run: clones.showCompare },
        { name: 'Manage clones', icon: 'host', run: clones.props.manage },
        {
          name: 'Refresh',
          icon: 'refresh',
          run: comparing || overview ? clones.props.refresh : refresh,
        },
        ...(canFind ? [{ name: 'Find', icon: 'find' as const, run: find }] : []),
        { name: 'All Commits', icon: 'commit', run: () => view('All Commits') },
        ...(target.bare
          ? []
          : [
              {
                name: 'Local Changes',
                icon: 'changes' as const,
                run: () => view('Local Changes'),
              },
            ]),
        { name: 'Reset layout', icon: 'split', run: reset },
      ]
  const matchingCommands = commands.filter((command) =>
    command.name.toLowerCase().includes(query.toLowerCase()),
  )
  const results = targets
    .map((item, index) => ({ ...item, index }))
    .filter((item) =>
      (
        hostName(item.host) +
        ' ' +
        item.name +
        ' ' +
        (item.live ? '' : item.branch) +
        ' ' +
        item.path
      )
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
  function navigateLaunch(event: ReactKeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return
    const right = event.key === 'ArrowRight'
    if (event.target instanceof HTMLInputElement && event.target.value) {
      const { selectionStart, selectionEnd, value } = event.target
      if (selectionStart !== selectionEnd || selectionStart !== (right ? value.length : 0)) return
    }
    const checkoutValues = results.map((item) => 'checkout-' + item.index)
    const commandValues = matchingCommands.map((command) => command.name)
    const from = right ? checkoutValues : commandValues
    const to = right ? commandValues : checkoutValues
    const index = from.indexOf(launchValue)
    if (index < 0 || !to.length) return
    event.preventDefault()
    setLaunchValue(to[Math.min(index, to.length - 1)])
  }
  const visibleRefs = target.live
    ? []
    : target.refs.filter((ref) => ref.name.toLowerCase().includes(state.filter.toLowerCase()))
  const search = state.search.toLowerCase()
  const [limit, setLimit] = useState(100)
  useEffect(() => setLimit(100), [active, search, state.mode])
  const searchResult = useQuery(searchQuery(target, state.mode, search))
  const matches = searchResult.data ?? []
  function refContext(event: React.MouseEvent, ref: Ref) {
    if (target.live) return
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
    if (target.live) return null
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
          {name}
          <Icon name={expanded ? 'down' : 'right'} />
        </button>
        {expanded && <div className="children">{content}</div>}
      </div>
    )
  }
  const nav = (
    <aside className={narrow ? 'drawer' : ''} style={{ width: narrow ? 264 : navWidth }}>
      <div className="routes">
        <Button
          disabled={target.bare}
          title={target.bare ? 'Bare repository' : ''}
          className={!comparing && state.view === 'Local Changes' ? 'chosen' : ''}
          onClick={() => view('Local Changes')}
        >
          <Icon name="changes" />
          Local Changes{dirty > 0 && <Badge className="count">{dirty}</Badge>}
        </Button>
        <Button
          className={!comparing && state.view === 'All Commits' ? 'chosen' : ''}
          onClick={() => view('All Commits')}
        >
          <Icon name="history" />
          All Commits
        </Button>
        <Button
          className={comparing ? 'chosen' : ''}
          onClick={() => {
            clones.showCompare()
            setDrawer(false)
          }}
        >
          <GitCompareArrows size={16} aria-hidden /> Compare clones
        </Button>
        {operation && <Button onClick={() => view('Local Changes')}>{operation}</Button>}
      </div>
      {target.live ? (
        <Tabs
          value={searchable && commitSearch.session.open ? 'Search' : 'Refs'}
          onValueChange={(value) => commitSearch.update({ open: value === 'Search' })}
        >
          {searchable && (
            <TabsList className="tabs" aria-label="Repository navigator">
              <TabsTrigger value="Refs" aria-label="References" title="References">
                <Icon name="branch" />
              </TabsTrigger>
              <TabsTrigger value="Search" aria-label="Search Commits" title="Search Commits">
                <Icon name="find" />
              </TabsTrigger>
            </TabsList>
          )}
          {searchable && (
            <TabsContent value="Search" className="nav-tab-content" tabIndex={-1}>
              <CommitSearch key={checkoutKey} search={commitSearch} selected={state.historyOid} />
            </TabsContent>
          )}
          <TabsContent value="Refs" className="nav-tab-content" tabIndex={-1}>
            <Navigator
              key={checkoutKey}
              target={target}
              status={status}
              csrf={account?.csrfToken}
              offline={disconnected}
              add={add}
              reveal={revealCommit}
              compare={target.compareEnabled ? compareRef : undefined}
              comparisonRevisions={comparisonRevisions}
              filter={state.filter}
              update={(filter) => update({ filter })}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <Tabs
          value={state.mode === 'Refs' ? 'Refs' : 'Search'}
          onValueChange={(name) => update({ mode: name === 'Refs' ? 'Refs' : 'Message' })}
        >
          <TabsList className="tabs" aria-label="Repository navigator">
            {['Refs', 'Search'].map((name) => (
              <TabsTrigger
                key={name}
                value={name}
                className={(name === 'Refs') === (state.mode === 'Refs') ? 'active' : ''}
              >
                <Icon name={name === 'Refs' ? 'branch' : 'find'} />
                <span className="sr-only">{name}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="Refs" className="nav-tab-content" tabIndex={-1}>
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
                group(
                  'Pinned',
                  visibleRefs.filter((ref) => pins.includes(ref.name)).map(refButton),
                )}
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
          </TabsContent>
          <TabsContent value="Search" className="nav-tab-content" tabIndex={-1}>
            <Filter
              value={state.search}
              update={(search) => update({ search })}
              placeholder="Search commits"
            />
            <NativeSelect
              aria-label="Search by"
              value={state.mode}
              onChange={(event) => update({ mode: searchModes[event.target.selectedIndex] })}
            >
              {searchModes.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </NativeSelect>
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
                <Button onClick={() => setLimit(limit + 100)}>Show more</Button>
              )}
              {(searchResult.isLoading || searchResult.isError) && (
                <ReadState result={searchResult} label="search results" />
              )}
              {search && !matches.length && (searchResult.isSuccess || target.head < 0) && (
                <p className="empty">No matches</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      )}
      <footer>
        <span
          className={
            disconnected || events.state === 'stale' || events.state === 'unavailable'
              ? 'dot offline'
              : 'dot'
          }
        />
        {disconnected
          ? 'Offline'
          : !target.live
            ? 'Connected'
            : {
                stale: 'Offline',
                unavailable: 'Unavailable',
                polling: 'Polling',
                connecting: 'Connecting',
                live: working.isFetching && working.data ? 'Updating…' : 'Connected',
              }[events.state]}
        {live && (
          <Button
            aria-live="polite"
            title="Pause simulated updates"
            onClick={() => setSimulate(false)}
          >
            Live demo · {observed || 'Waiting'}
          </Button>
        )}
      </footer>
    </aside>
  )
  const props = {
    state,
    update,
    target,
    split,
    setSplit,
    preview,
    setPreview,
    diffScroll,
  }
  return (
    <>
      <header>
        <div className={'toolbar' + (standalone ? ' local-toolbar' : '')}>
          <div className="brand">
            <GitFork aria-hidden size={20} strokeWidth={2.2} />
            Forkette
          </div>
          <div className="tools">
            <Action icon="open" label="Open" click={() => show('Open')}>
              Open <kbd>Ctrl K</kbd>
            </Action>
            <Action
              icon="refresh"
              label="Refresh"
              click={overview || comparing ? clones.props.refresh : refresh}
              disabled={!visible && !overview}
            >
              Refresh
            </Action>
            <Action icon="find" label="Find" click={find} disabled={!canFind}>
              Find
            </Action>
          </div>
          {standalone && narrow && <Action icon="open" label="Open" click={() => show('Open')} />}
          {visible && !overview && (
            <Button
              className="context"
              aria-label={'Repository: ' + target.name}
              onClick={() => show('Repository')}
              title={target.path}
            >
              <Icon name="host" />
              {hostName(target.host)}
              <span>/</span>
              <strong>{target.name}</strong>
              <span
                className="branch-chip"
                title={head && head.kind !== 'unborn' ? head.oid : branch}
              >
                <Icon name="branch" />
                <span className="truncate">{branch}</span>
              </span>
              <Icon name="down" />
            </Button>
          )}
          {overview && <div style={{ flex: 1 }} />}
          {narrow && visible && !overview && <CloneMenu {...clones.props} />}
          <div className="tools">
            {visible && !narrow && !overview && <CloneMenu {...clones.props} />}
            {!standalone && (
              <Action icon="host" label="Hosts" click={openHosts ?? (() => show('Hosts'))}>
                Hosts <Icon name="down" />
              </Action>
            )}
          </div>
          {standalone &&
            openHosts &&
            (narrow ? (
              <Action icon="folder" label="Manage local repositories" click={openHosts} />
            ) : (
              <Action icon="folder" label="Manage local repositories" click={openHosts}>
                Local repositories
              </Action>
            ))}
          {overview && narrow && !standalone ? (
            <Button onClick={() => show('Open')}>Open</Button>
          ) : (
            <Action icon="more" label="More" click={() => show('More')} disabled={!visible} />
          )}
        </div>
        <div className="tab-strip">
          {visible && !overview && (
            <Action
              icon={narrow || hidden ? 'openLeft' : 'closeLeft'}
              label={narrow ? 'Navigator' : hidden ? 'Show navigator' : 'Hide navigator'}
              click={() => {
                if (narrow) setDrawer(true)
                else setHidden(!hidden)
              }}
            />
          )}
          <div className="tab-bar" ref={tabBar}>
            <div className={'repo-tab overview-tab ' + (overview ? 'active' : '')}>
              <button
                aria-label="Repositories"
                aria-current={overview ? 'page' : undefined}
                onClick={() => {
                  clones.props.overview()
                  setPanel('')
                }}
              >
                <PanelsTopLeft size={15} aria-hidden /> Repositories
              </button>
            </div>
            {tabs.map((index) => (
              <div
                key={ids[index]}
                className={'repo-tab ' + (!overview && index === active ? 'active' : '')}
                title={targets[index].path}
                onContextMenu={(event) =>
                  menu(
                    event,
                    [
                      ['Close', () => close(index)],
                      tabs.length > 1 && ['Close All', closeAll],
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
                  <FolderGit2 size={15} aria-hidden />
                  {hostName(targets[index].host)}
                  <span>/</span>
                  {tabName(targets[index])}
                </button>
                {hostOffline(targets[index].host) ? (
                  <span className="dot offline" aria-label="Offline" title="Offline" />
                ) : index !== active && targets[index].live && !targets[index].bare ? (
                  <BackgroundChanges target={targets[index]} open={() => openChanges(index)} />
                ) : (
                  (index === active && working.data
                    ? dirty > 0
                    : !targets[index].live && targets[index].dirty) && (
                    <button
                      className="dirty"
                      aria-label="Open Local Changes"
                      onClick={() => openChanges(index)}
                    />
                  )
                )}
                <Action
                  icon="close"
                  label={'Close ' + hostName(targets[index].host) + ' / ' + tabName(targets[index])}
                  click={() => close(index)}
                />
              </div>
            ))}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label="Open repository" title="Open repository">
                <Icon name="plus" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[min(340px,95vw)]">
              <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                Recently opened
              </div>
              {recentIndices.slice(0, 10).map((index) => {
                const item = targets[index]
                return (
                  <DropdownMenuItem key={ids[index]} onSelect={() => open(index)} title={item.path}>
                    <FolderGit2 size={16} aria-hidden className="shrink-0" />
                    <span className="min-w-0">
                      <span className="block truncate">
                        {hostName(item.host)} / {item.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground" dir="rtl">
                        <bdi>{item.path}</bdi>
                      </span>
                    </span>
                  </DropdownMenuItem>
                )
              })}
              {!recentIndices.length && (
                <DropdownMenuItem disabled>No recent repositories</DropdownMenuItem>
              )}
              {browseFolders && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={browseFolders}>
                    <Icon name="folder" /> Browse folders
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {narrow && visible && !overview && !target.bare && (
            <Button
              onClick={() => view(state.view === 'All Commits' ? 'Local Changes' : 'All Commits')}
            >
              {state.view === 'All Commits' ? 'Local Changes' : 'All Commits'}
            </Button>
          )}
        </div>
      </header>
      {clones.managing && (
        <CloneGroupsDialog {...clones.props} close={clones.close} save={clones.save} />
      )}
      {overview && <Repositories {...clones.props} />}
      {!visible && !overview && (
        <div className="lan-workspace-empty" role="status">
          {unavailable
            ? 'This checkout is no longer registered.'
            : 'Choose a checkout to start reviewing.'}
        </div>
      )}
      {visible && !overview && (
        <div className="body">
          {narrow ? (
            <Sheet open={drawer} onOpenChange={setDrawer}>
              <SheetContent aria-describedby={undefined}>
                <SheetTitle className="sr-only">Navigator</SheetTitle>
                {nav}
              </SheetContent>
            </Sheet>
          ) : (
            !hidden && (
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
            )
          )}
          <main>
            {comparing ? (
              <CompareClones {...clones.props} />
            ) : (
              <FileTools
                key={checkoutKey}
                target={target}
                state={state}
                update={update}
                live={
                  target.live
                    ? {
                        supported: target.filesEnabled,
                        branch,
                        head: head && head.kind !== 'unborn' ? head.oid : undefined,
                        reveal: (oid, generation) => {
                          const stash = state.view === 'All Commits' && state.stashOid
                          revealCommit(oid, generation)
                          if (stash) update({ stashOid: stash })
                        },
                      }
                    : undefined
                }
              >
                {state.stashOid && state.view === 'All Commits' && (
                  <div className="banner history-banner">
                    Stash comparison{' '}
                    <Button onClick={() => view('All Commits')}>Return to All Commits</Button>
                  </div>
                )}
                {disconnected && (
                  <div className="banner" role="status">
                    {hostName(target.host)} offline · Showing cached results
                  </div>
                )}
                {target.live && !disconnected && events.state === 'stale' && (
                  <div className="banner" role="status">
                    Connection lost · Showing cached results
                    {events.lastContact &&
                      ' · Last contact ' + new Date(events.lastContact).toLocaleTimeString()}
                  </div>
                )}
                {target.live && !disconnected && events.state === 'unavailable' && (
                  <div className="banner" role="status">
                    Checkout updates unavailable
                  </div>
                )}
                {target.live && !disconnected && events.state === 'polling' && (
                  <div className="banner" role="status">
                    Polling for repository updates
                  </div>
                )}
                {showWorking && working.isError && (
                  <ReadState result={working} label="local changes" />
                )}
                {showWorking && !working.data && !target.bare ? (
                  working.isError ? null : (
                    <ReadState result={working} label="local changes" />
                  )
                ) : state.view === 'Local Changes' ? (
                  <Review
                    key={checkoutKey}
                    {...props}
                    files={files}
                    snapshot={status?.snapshot}
                    history={() => view('All Commits')}
                  />
                ) : target.live ? (
                  <History
                    key={checkoutKey + ':' + referenceVisit}
                    {...props}
                    gravatar={
                      gravatar.enabled &&
                      gravatar.online &&
                      !disconnected &&
                      events.state !== 'stale' &&
                      events.state !== 'unavailable'
                    }
                    target={target}
                    position={historyPosition}
                    search={state.stashOid ? undefined : commitSearch.highlights}
                    workingSnapshot={status?.snapshot}
                    manualRefresh={
                      manualHistoryRefresh?.key === checkoutKey ? manualHistoryRefresh.time : 0
                    }
                    height={graphHeight}
                    maxHeight={body - 200}
                    resize={(value) => setHeight(value / body)}
                    reset={() => setHeight(0.52)}
                  />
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
                          key={checkoutKey}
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
                          inspect={(tab) =>
                            update({
                              tab,
                              compareLocal: false,
                              collapsed: false,
                            })
                          }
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
                          key={checkoutKey}
                          {...props}
                          target={target}
                          select={select}
                        />
                      </>
                    )}
                  </>
                )}
              </FileTools>
            )}
          </main>
        </div>
      )}
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel('')
        }}
      >
        <DialogContent
          ref={panelContent}
          aria-describedby={undefined}
          className={panel === 'Repository Statistics' ? 'statistics-dialog' : 'popup ' + panel}
          onKeyDown={panel === 'Open' || panel === 'Repository Statistics' ? undefined : dialogKey}
          onOpenAutoFocus={(event) => {
            const opener = document.activeElement
            if (opener instanceof HTMLElement && !panelContent.current?.contains(opener)) {
              panelOpener.current = opener
            }
            const first = panelContent.current?.querySelector<HTMLElement>(
              initialPanelControl(panel),
            )
            if (first) {
              event.preventDefault()
              first.focus()
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const opener = panelOpener.current
            panelOpener.current = null
            if (opener?.isConnected && document.activeElement === document.body) opener.focus()
          }}
        >
          <div className="header">
            {panel === 'Scenarios' && (
              <Button aria-label="Back to More" onClick={() => show('More')}>
                <ChevronLeft size={16} />
              </Button>
            )}
            <DialogTitle asChild>
              {panel === 'Repository Statistics' ? (
                <h2>Repository Statistics</h2>
              ) : (
                <strong>{panel === 'Open' ? 'Quick Launch' : panel}</strong>
              )}
            </DialogTitle>
            <DialogClose asChild>
              <Button title="Close" aria-label="Close">
                <Icon name="close" />
              </Button>
            </DialogClose>
          </div>
          {panel === 'Open' && (
            <Command
              label="Search repositories and commands"
              loop
              shouldFilter={false}
              value={launchValue}
              onValueChange={setLaunchValue}
              onKeyDown={navigateLaunch}
            >
              <CommandInput
                value={query}
                placeholder="Search repositories and commands"
                onValueChange={(value) => {
                  setQuery(value)
                  setLaunchValue('')
                }}
              />
              <CommandList>
                {!results.length && !matchingCommands.length && (
                  <CommandEmpty>No repositories or commands found</CommandEmpty>
                )}
                {results.length > 0 && (
                  <ScrollArea>
                    <CommandGroup
                      heading={openHosts ? 'Registered checkouts' : 'Recent repositories'}
                    >
                      {results.map((item) => (
                        <CommandItem
                          key={ids[item.index]}
                          value={'checkout-' + item.index}
                          onSelect={() => open(item.index)}
                        >
                          <Icon name="host" />
                          <span
                            className="truncate"
                            title={hostName(item.host) + ' / ' + item.name}
                          >
                            {hostName(item.host)} / <strong>{item.name}</strong>
                            {hostOffline(item.host) && ' · Offline'}
                          </span>
                          <code className="truncate" title={item.path}>
                            {item.path}
                          </code>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </ScrollArea>
                )}
                {matchingCommands.length > 0 && (
                  <ScrollArea>
                    <CommandGroup heading="Commands">
                      {matchingCommands.map((command) => (
                        <CommandItem
                          key={command.name}
                          value={command.name}
                          onSelect={() => {
                            setPanel('')
                            command.run()
                          }}
                        >
                          <Icon name={command.icon} />
                          {command.name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </ScrollArea>
                )}
              </CommandList>
            </Command>
          )}
          {panel === 'Open' && (
            <div className="quick-launch-actions">
              {browseFolders && (
                <Button
                  onClick={() => {
                    setPanel('')
                    browseFolders()
                  }}
                >
                  <Icon name="folder" /> Browse folders
                </Button>
              )}
              <span>
                <kbd>↑↓</kbd> Navigate
              </span>
              {results.length > 0 && matchingCommands.length > 0 && (
                <span>
                  <kbd>←→</kbd> Switch column
                </span>
              )}
              <span>
                <kbd>Enter</kbd> Select
              </span>
            </div>
          )}
          {panel === 'Repository' && (
            <>
              <ScrollArea>
                <dl className="repository-details">
                  <dt>Checkout</dt>
                  <dd>
                    {hostName(target.host)} / <strong>{target.name}</strong>
                  </dd>
                  <dt>Branch</dt>
                  <dd>
                    <Icon name="branch" /> {branch}
                  </dd>
                  {head && head.kind !== 'unborn' && (
                    <>
                      <dt>HEAD</dt>
                      <dd>
                        <code>{head.oid}</code>
                      </dd>
                    </>
                  )}
                  <dt>Host path</dt>
                  <dd>
                    <code>{target.path}</code>
                  </dd>
                </dl>
              </ScrollArea>
              <div className="dialog-actions">
                <Button onClick={() => navigator.clipboard.writeText(target.path)}>
                  <Icon name="copy" /> Copy host path
                </Button>
                {target.live && target.statisticsEnabled && (
                  <Button variant="outline" onClick={() => show('Repository Statistics')}>
                    <ChartColumn size={16} /> Repository Statistics…
                  </Button>
                )}
              </div>
            </>
          )}
          {panel === 'Repository Statistics' && target.live && (
            <RepositoryStatistics key={checkoutKey} target={target} />
          )}
          {panel === 'Hosts' && (
            <ScrollArea>
              <div className="lan-panel">
                {[...new Set(targets.map((t) => t.host))].map((host) => (
                  <section key={host}>
                    <div className="lan-actions">
                      <Icon name="host" /> <strong>{host}</strong>
                      <HostStatus online={!offline || host !== demo?.host} />
                    </div>
                    <CheckoutRows
                      registered={targets.filter((item) => item.host === host)}
                      open={(item) => open(targets.indexOf(item))}
                    />
                  </section>
                ))}
              </div>
            </ScrollArea>
          )}
          {panel === 'More' && (
            <ScrollArea>
              <div className="dialog-menu">
                {narrow && !standalone && (
                  <Button onClick={() => show('Open')}>
                    <Icon name="open" /> Open
                  </Button>
                )}
                {narrow && !overview && !comparing && (
                  <Button
                    onClick={() => {
                      setPanel('')
                      void refresh()
                    }}
                  >
                    <Icon name="refresh" /> Refresh
                  </Button>
                )}
                {narrow && canFind && (
                  <Button
                    onClick={() => {
                      setPanel('')
                      find()
                    }}
                  >
                    <Icon name="find" /> Find
                  </Button>
                )}
                {narrow && !standalone && (
                  <Button
                    onClick={() => {
                      if (openHosts) {
                        setPanel('')
                        openHosts()
                      } else show('Hosts')
                    }}
                  >
                    <Icon name="host" /> Hosts
                  </Button>
                )}
                {target.live && (
                  <Button onClick={() => show('Gravatar')}>
                    <UserRound size={16} /> Gravatar
                  </Button>
                )}
                <Button onClick={reset}>
                  <PanelsTopLeft size={16} /> Reset layout
                </Button>
                {demo && (
                  <Button onClick={() => show('Scenarios')}>
                    <FlaskConical size={16} /> Mock scenarios <ChevronRight size={16} />
                  </Button>
                )}
              </div>
            </ScrollArea>
          )}
          {panel === 'Gravatar' && (
            <ScrollArea>
              <div className="gravatar-settings">
                <Button
                  role="switch"
                  aria-label="Use Gravatar"
                  aria-checked={gravatar.enabled}
                  onClick={gravatar.toggle}
                >
                  Use Gravatar <span>{gravatar.enabled ? 'On' : 'Off'}</span>
                </Button>
                <p>
                  Show author pictures in All Commits and Commit details. Your browser sends a hash
                  of each author’s email to Gravatar for the checkouts you review in this workspace.
                </p>
                {target.live && !target.avatarsEnabled && (
                  <p>Update this host’s agent to enable Gravatar lookups.</p>
                )}
              </div>
            </ScrollArea>
          )}
          {demo && panel === 'Scenarios' && (
            <>
              <ScrollArea>
                <div className="dialog-menu">
                  <Button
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
                    {simulate ? <Pause size={16} /> : <Play size={16} />}
                    {simulate ? 'Pause simulated updates' : 'Simulate live agent edits'}
                  </Button>
                  {demo.actions.map((action, index) => (
                    <Button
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
                      {index === 0 ? <FilePenLine size={16} /> : <Icon name="changes" />}
                      {action.name}
                    </Button>
                  ))}
                  <Button
                    onClick={() => {
                      setOffline(!offline)
                      setPanel('')
                    }}
                  >
                    <Unplug size={16} /> {offline ? 'Reconnect' : 'Disconnect'} {demo.host}
                  </Button>
                </div>
              </ScrollArea>
              <div className="dialog-actions">
                <Button
                  onClick={() => {
                    setSimulate(false)
                    demo.reset()
                    setOffline(false)
                    setPagesById({})
                    void client.invalidateQueries({
                      queryKey: workingQuery(targets[demo.target]).queryKey,
                    })
                    reset()
                  }}
                >
                  <RotateCcw size={16} /> Reset scenarios
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
