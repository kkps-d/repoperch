import type { GraphRow } from '@forkette/contracts'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { localCommitTime } from '@/lib/utils'
import { AuthorAvatar, useAvatarHashes } from './AuthorAvatar'
import { Action, Divider } from './controls'
import { ApiError } from './data/live'
import type { HistoryPage, LiveCheckout } from './data/model'
import { compareQuery, commitQuery, historyHeadQuery, historyQuery, targetKey } from './data/queries'
import { copy, useMenu } from './Menu'
import { ReadState } from './ReadState'
import { highlight, type SearchHighlights } from './Search'
import { HistoryRefs, LiveInspector, type Props } from './Review'
import { swapComparison, type Page } from './workspace'

const rowHeight = 32
const headerHeight = 40
const overscan = 20
const colors = [
  '#5289e4',
  '#ca69c6',
  '#26a478',
  '#e28f48',
  '#7e73da',
  '#b2a13b',
  '#28a6bc',
  '#e06b83',
]
const laneColor = (color: number) => colors[color % colors.length]
const x = (lane: number) => 12 + lane * 14

function Lanes({ row, head, width }: { row: GraphRow; head: boolean; width: number }) {
  const center = x(row.lane)
  const color = laneColor(row.color)
  return (
    <svg width={width} height={rowHeight} aria-hidden="true" fill="none" strokeWidth="2">
      {row.connected && <path d={`M${center} 0V16`} stroke={color} />}
      {row.edges.map(({ from, to, color, boundary, through }, index) => (
        <path
          key={index}
          stroke={laneColor(color)}
          strokeDasharray={boundary ? '2 2' : undefined}
          d={`M${x(from)} ${through ? 0 : 16}C${x(from)} 20 ${x(to)} 17 ${x(to)} ${boundary ? 27 : 32}`}
        />
      ))}
      {head && <circle cx={center} cy="16" r="8" stroke={color} strokeWidth="1" />}
      <circle
        cx={center}
        cy="16"
        r={row.parents.length > 1 ? 5 : 3}
        stroke={color}
        fill={row.parents.length > 1 ? 'var(--background)' : color}
      />
    </svg>
  )
}

type Position = { top: number; left: number }
type Visit = { selection: Partial<Page>; position: Position; inspectorTop: number }
export type HistoryPosition = Position & { trail: Visit[]; renewal: number; visited?: boolean }

export function History({
  target,
  gravatar,
  position,
  manualRefresh,
  workingSnapshot,
  search,
  height,
  maxHeight,
  resize,
  reset,
  ...props
}: Props & {
  target: LiveCheckout
  gravatar: boolean
  position: HistoryPosition
  manualRefresh: number
  workingSnapshot?: string
  search?: SearchHighlights
  height: number
  maxHeight: number
  resize: (value: number) => void
  reset: () => void
}) {
  const { state, update } = props
  const client = useQueryClient()
  const browse = useInfiniteQuery(historyQuery(target, state.stashOid))
  const tip = useQuery({ ...historyHeadQuery(target, state.stashOid), enabled: false })
  const first = browse.data?.pages[0]
  const rows = useMemo(() => browse.data?.pages.flatMap((page) => page.items) ?? [], [browse.data])
  const head = first?.head.kind === 'unborn' ? undefined : first?.head.oid
  const oid = state.historyOid ?? first?.items.find((row) => row.oid === head)?.oid ?? rows[0]?.oid
  const canCompare = target.compareEnabled && !state.stashOid
  const canCompareLocal = target.compareWorkingEnabled && !target.bare && !state.stashOid
  const localComparison = canCompareLocal && state.compareLocal
  const comparison = canCompare ? state.comparison : undefined
  const historySelection = canCompare ? state.historySelection : undefined
  const members = comparison
    ? [comparison.base, comparison.tip]
    : (historySelection ?? (oid ? [oid] : []))
  const selected = rows.findIndex((row) => row.oid === oid)
  const detail = useQuery({
    ...commitQuery(target, first?.generation ?? '', oid ?? '', position.renewal),
    enabled: !!first && !!oid,
  })
  const missing = detail.error instanceof ApiError && detail.error.code === 'REVISION_MISSING'
  const [range, setRange] = useState({ start: 0, end: 0 })
  const visibleEnd = range.end
  const avatars = useAvatarHashes(
    target,
    gravatar ? first?.generation : undefined,
    rows,
    range.start,
    state.expanded ? 0 : range.end,
    oid,
  )
  const [reveal, setReveal] = useState<{ oid: string; position?: Position } | undefined>(() =>
    !position.visited && state.historyOid ? { oid: state.historyOid } : undefined,
  )
  const [inspectorRestore, setInspectorRestore] = useState<{ oid: string; top: number }>()
  const expired = browse.error instanceof ApiError && browse.error.code === 'CURSOR_EXPIRED'
  const newer = tip.data && first && tip.data.generation !== first.generation ? tip.data : undefined
  const [restarting, setRestarting] = useState(false)
  const lastRefresh = useRef(manualRefresh)
  const recoveredCursor = useRef<string>(undefined)
  const mounted = useRef(false)
  const activeOid = useRef(oid)

  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useLayoutEffect(() => {
    activeOid.current = oid
  }, [oid])

  useEffect(() => {
    const cursor = browse.data?.pages.at(-1)?.nextCursor
    if (!expired || !cursor || recoveredCursor.current === cursor) return
    recoveredCursor.current = cursor
    void restart()
  }, [expired, browse.data])

  useEffect(() => {
    if (lastRefresh.current === manualRefresh) return
    lastRefresh.current = manualRefresh
    const failed = client
      .getQueryCache()
      .findAll({ queryKey: targetKey(target), type: 'active' })
      .some((query) => {
        const { error } = query.state
        const kind = query.queryKey[3]
        return (
          error instanceof ApiError &&
          ((['history', 'commit', 'commit-changes', 'compare', 'compare-working'].includes(
            String(kind),
          ) &&
            error.code === 'CURSOR_EXPIRED') ||
            (kind === 'diff' &&
              query.queryKey[4] === first?.generation &&
              error.code === 'INVALID_QUERY'))
        )
      })
    if (failed && !restarting) void restart(tip.data)
  }, [manualRefresh])

  useEffect(() => {
    if (!browse.hasNextPage || browse.isFetching || browse.isFetchNextPageError) return
    if (
      (oid && selected < 0 && !missing && detail.data) ||
      (visibleEnd > 0 && visibleEnd + overscan >= rows.length)
    ) {
      void browse.fetchNextPage()
    }
  }, [
    browse.hasNextPage,
    browse.isFetching,
    browse.isFetchNextPageError,
    browse.fetchNextPage,
    oid,
    missing,
    detail.data,
    selected,
    visibleEnd,
    rows.length,
  ])

  function choose(next: string, selection = [next]) {
    if (oid !== next || comparison || historySelection || localComparison || selection.length > 1) {
      setInspectorRestore(undefined)
      update({
        historyOid: next,
        parent: 'all',
        historyPath: undefined,
        compareLocal: false,
        compareLocalPath: undefined,
        collapsed: false,
        historySelection: selection.length > 2 ? selection : undefined,
        comparison:
          selection.length === 2
            ? { base: selection[1], tip: selection[0], auto: true, mode: 'direct' }
            : undefined,
        tab: selection.length > 1 ? 'Changes' : state.tab,
      })
      props.setPreview(false)
    }
    setReveal({ oid: next })
  }

  function compareHead(next: string) {
    if (!head || head === next) return
    choose(next)
    update({
      comparison: { base: next, tip: head, mode: 'direct' },
      historySelection: undefined,
      tab: 'Changes',
      collapsed: false,
    })
  }

  function compareLocal(next: string) {
    setInspectorRestore(undefined)
    update({
      historyOid: next,
      parent: 'all',
      historySelection: undefined,
      comparison: undefined,
      compareLocal: true,
      compareLocalPath: undefined,
      tab: 'Changes',
      collapsed: false,
    })
    props.setPreview(false)
    setReveal({ oid: next })
  }

  function comparisonActions() {
    if (!first || !comparison) return
    const query = compareQuery(target, first.generation, position.renewal, comparison)
    const direction = client.getQueryData(query.queryKey)?.pages[0]
    const pathId = comparison.pathId ?? direction?.items[0]?.pathId
    return {
      swap:
        direction || !comparison.auto
          ? () => update({ comparison: swapComparison({ ...comparison, pathId }, direction) })
          : undefined,
      copy: () => copy((direction ? [direction.from, direction.to] : members).join('\n')),
    }
  }

  function follow(next: string, inspectorTop: number) {
    if (!oid) return
    position.trail.push({
      selection: {
        historyOid: oid,
        historyPath: state.historyPath,
        path: state.path,
        treeDisplayPath: state.treeDisplayPath,
        treeDirectoryPathIds: state.treeDirectoryPathIds,
        parent: state.parent,
        tab: state.tab,
        historySelection,
        comparison,
        compareLocal: !!localComparison,
        compareLocalPath: state.compareLocalPath,
      },
      position: { top: position.top, left: position.left },
      inspectorTop,
    })
    choose(next)
  }

  function back() {
    const visit = position.trail.pop()
    if (!visit?.selection.historyOid) return
    update(visit.selection)
    props.setPreview(false)
    setInspectorRestore({ oid: visit.selection.historyOid, top: visit.inspectorTop })
    setReveal({ oid: visit.selection.historyOid, position: visit.position })
  }

  async function restart(page?: HistoryPage) {
    setRestarting(true)
    try {
      const next = page ?? (await tip.refetch({ throwOnError: true })).data
      if (!next || !mounted.current) return
      const { queryKey } = historyQuery(target, state.stashOid)
      await client.cancelQueries({ queryKey, exact: true })
      if (!mounted.current) return
      const selection = activeOid.current
      position.renewal++
      client.setQueryData(queryKey, { pages: [next], pageParams: [null] })
      if (selection) {
        update({ historyOid: selection })
        setReveal({ oid: selection })
      }
    } catch {
      // The tip query exposes the error and can be retried.
    } finally {
      setRestarting(false)
    }
  }

  if (!first) return <ReadState result={browse} label="commit history" />

  const gap =
    !!oid && selected < 0 && (missing || (!browse.hasNextPage && !browse.isFetchNextPageError))
  return (
    <>
      {newer && (
        <div className="banner history-banner" role="status">
          Repository references changed
          <Button onClick={() => void restart(newer)} disabled={restarting}>
            Show new history
          </Button>
        </div>
      )}
      {tip.isError && <ReadState result={tip} label="new history" />}
      {browse.isFetchNextPageError && (
        <ReadState
          result={browse}
          label="more commits"
          retry={() => void (expired ? restart() : browse.fetchNextPage())}
        />
      )}
      {gap && (
        <div className="banner history-banner" role="status">
          {oid.slice(0, 12)} is outside the available history
          {rows[0] && <Button onClick={() => choose(rows[0].oid)}>Select first commit</Button>}
        </div>
      )}
      {!state.expanded && (
        <div
          className="graph-area"
          style={{
            height: state.collapsed ? 'auto' : height,
            flex: state.collapsed || !oid ? 1 : undefined,
          }}
        >
          <HistoryGraph
            avatars={avatars}
            filesEnabled={target.filesEnabled}
            search={search}
            rows={rows}
            first={first}
            head={head}
            oid={oid}
            members={members}
            canCompare={canCompare}
            compareHead={compareHead}
            compareLocal={canCompareLocal ? compareLocal : undefined}
            comparisonActions={comparisonActions}
            position={position}
            reveal={reveal}
            revealed={setReveal}
            choose={choose}
            visible={setRange}
            inspect={(tab) => update({ tab, collapsed: false })}
            expand={() => update({ expanded: true, collapsed: false })}
            loading={browse.isFetchingNextPage}
            hasNext={browse.hasNextPage}
          />
        </div>
      )}
      {oid && (
        <>
          {!state.expanded && !state.collapsed && (
            <Divider
              axis="y"
              size={height}
              min={180}
              max={maxHeight}
              update={resize}
              reset={reset}
            />
          )}
          <LiveInspector
            {...props}
            avatarHash={avatars[oid]}
            comparisonRows={rows}
            search={search}
            target={target}
            oid={oid}
            fallback={rows[selected]}
            detail={detail}
            generation={first.generation}
            renewal={position.renewal}
            workingSnapshot={workingSnapshot}
            manualRefresh={manualRefresh}
            restart={() => void restart()}
            head={first.head}
            follow={follow}
            restoreScroll={inspectorRestore?.oid === oid ? inspectorRestore.top : 0}
            back={position.trail.length ? back : undefined}
          />
        </>
      )}
    </>
  )
}

function HistoryGraph({
  avatars,
  filesEnabled,
  search,
  rows,
  first,
  head,
  oid,
  members,
  canCompare,
  compareHead,
  compareLocal,
  comparisonActions,
  position,
  reveal,
  revealed,
  choose,
  visible,
  inspect,
  expand,
  loading,
  hasNext,
}: {
  avatars: Record<string, string>
  filesEnabled: boolean
  search?: SearchHighlights
  rows: GraphRow[]
  first: HistoryPage
  head?: string
  oid?: string
  members: string[]
  canCompare: boolean
  compareHead: (oid: string) => void
  compareLocal?: (oid: string) => void
  comparisonActions: () => { swap?: () => void; copy: () => Promise<void> } | undefined
  position: HistoryPosition
  reveal?: { oid: string; position?: Position }
  revealed: (reveal: undefined) => void
  choose: (oid: string, selection?: string[]) => void
  visible: (range: { start: number; end: number }) => void
  inspect: (tab: 'Commit' | 'Changes' | 'File Tree') => void
  expand: () => void
  loading: boolean
  hasNext: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef(oid)
  const menu = useMenu()
  const [scrollRow, setScrollRow] = useState(Math.floor(position.top / rowHeight))
  const [visibleCount, setVisibleCount] = useState(0)
  const visibleStart = Math.max(0, Math.min(scrollRow, rows.length - visibleCount))
  const start = Math.max(0, visibleStart - overscan)
  const end = Math.min(rows.length, visibleStart + visibleCount + overscan)
  const selected = rows.findIndex((row) => row.oid === oid)
  const selection = useMemo(() => new Set(members), [members])
  const width = useMemo(() => {
    let lanes = 0
    for (const row of rows) {
      lanes = Math.max(lanes, row.lane, row.incoming - 1, row.outgoing - 1)
      for (const edge of row.edges) lanes = Math.max(lanes, edge.from, edge.to)
    }
    return Math.max(78, x(lanes) + 12)
  }, [rows])
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    position.visited = true
    element.scrollTop = position.top
    element.scrollLeft = position.left
    const measure = () =>
      setVisibleCount(Math.ceil(Math.max(0, element.clientHeight - headerHeight) / rowHeight))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [position])
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !reveal || selected < 0 || oid !== reveal.oid) return
    if (reveal.position) {
      element.scrollTop = reveal.position.top
      element.scrollLeft = reveal.position.left
    } else {
      const offset = selected * rowHeight
      if (offset < element.scrollTop) element.scrollTop = offset
      else if (offset + rowHeight > element.scrollTop + element.clientHeight - headerHeight)
        element.scrollTop = offset + rowHeight - element.clientHeight + headerHeight
    }
    setScrollRow(Math.floor(element.scrollTop / rowHeight))
    revealed(undefined)
  }, [reveal, oid, selected, revealed])
  useEffect(() => {
    if (visibleCount) visible({ start: visibleStart, end: visibleStart + visibleCount })
  }, [visible, visibleCount, visibleStart])

  useLayoutEffect(() => {
    if (members.length === 1) anchor.current = oid
  }, [members.length, oid])

  function select(next: GraphRow, offset: number, range: boolean, toggle: boolean) {
    if (canCompare && range) {
      const index = rows.findIndex((row) => row.oid === anchor.current)
      if (index >= 0) {
        const from = Math.min(index, offset)
        const to = Math.max(index, offset)
        choose(next.oid, rows.slice(from, to + 1).map((row) => row.oid))
        return
      }
    }
    anchor.current = next.oid
    if (canCompare && toggle) {
      const ids = new Set(selection)
      if (ids.has(next.oid)) {
        if (ids.size === 1) return
        ids.delete(next.oid)
      } else ids.add(next.oid)
      const ordered = rows.filter((row) => ids.delete(row.oid)).map((row) => row.oid)
      ordered.push(...ids)
      const focused = ordered.includes(next.oid) ? next.oid : ordered[0]
      anchor.current = focused
      choose(focused, ordered)
    } else choose(next.oid)
  }

  function context(event: React.MouseEvent, row: GraphRow) {
    if (selection.has(row.oid) && members.length > 1) {
      const actions = comparisonActions()
      const swap = actions?.swap
      menu(
        event,
        [
          !!swap && ['Swap', swap],
          ['Copy Commit SHAs', actions?.copy ?? (() => copy(members.join('\n')))],
        ],
        list.current!,
      )
      return
    }
    choose(row.oid)
    menu(
      event,
      [
        ['Open Commit', () => inspect('Commit')],
        ['Show Changes', () => inspect('Changes')],
        filesEnabled && ['Show File Tree', () => inspect('File Tree')],
        canCompare &&
          !!head &&
          head !== row.oid && ['Compare with HEAD', () => compareHead(row.oid)],
        !!compareLocal && ['Compare to Local Changes', () => compareLocal(row.oid)],
        null,
        ['Copy Subject', () => copy(row.subject)],
        ['Copy Commit SHA', () => copy(row.oid)],
      ],
      list.current!,
    )
  }

  const abbr = (id: string) => id.slice(0, 12)
  return (
    <section
      className="graph live-history"
      style={
        { '--commit-height': rowHeight + 'px', '--lane-width': width + 'px' } as React.CSSProperties
      }
    >
      <div
        className="graph-scroll scroll"
        ref={list}
        tabIndex={0}
        role="listbox"
        aria-label="Commit history"
        aria-multiselectable={canCompare || undefined}
        aria-busy={loading}
        aria-activedescendant={
          oid && selected >= start && selected < end ? 'commit-' + oid : undefined
        }
        onScroll={(event) => {
          const element = event.currentTarget
          position.top = element.scrollTop
          position.left = element.scrollLeft
          setScrollRow(Math.floor(position.top / rowHeight))
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || !rows.length) return
          if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && oid) {
            const row = document.getElementById('commit-' + oid)
            if (row) {
              event.preventDefault()
              const box = row.getBoundingClientRect()
              row.dispatchEvent(
                new MouseEvent('contextmenu', {
                  bubbles: true,
                  cancelable: true,
                  clientX: box.left + 80,
                  clientY: box.bottom,
                }),
              )
            }
            return
          }
          if (event.key === ' ' && oid) {
            event.preventDefault()
            expand()
            return
          }
          const offset =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? rows.length - 1
                : event.key === 'ArrowUp'
                  ? selected - 1
                  : event.key === 'ArrowDown'
                    ? selected + 1
                    : undefined
          if (offset !== undefined) {
            event.preventDefault()
            if (rows[offset]) select(rows[offset], offset, event.shiftKey, false)
          }
        }}
      >
        <div className="columns header">
          <Action
            icon="commit"
            label="Reveal HEAD"
            click={() => head && choose(head)}
            disabled={!head}
          >
            Graph
          </Action>
          <span>Subject</span>
          <span className="author">Author</span>
          <span>Commit</span>
          <span className="date">Date</span>
        </div>
        {!rows.length && <p className="empty">No commits yet</p>}
        <div style={{ height: rows.length * rowHeight, paddingTop: start * rowHeight }}>
          {rows.slice(start, end).map((row, index) => {
            const match = search?.matches.has(row.oid)
            const query = match ? search?.query : undefined
            return (
              <div
                key={row.oid}
                id={'commit-' + row.oid}
                role="option"
                className="columns commit-row"
                data-search-match={match || undefined}
                aria-selected={selection.has(row.oid)}
                aria-setsize={hasNext ? -1 : rows.length}
                aria-posinset={start + index + 1}
                title={row.subject + ' · ' + row.author + ' · ' + row.oid}
                onClick={(event) => {
                  list.current?.focus()
                  select(row, start + index, event.shiftKey, event.ctrlKey || event.metaKey)
                }}
                onContextMenu={(event) => context(event, row)}
              >
                <Lanes row={row} head={row.oid === head} width={width} />
                <div className="subject">
                  <HistoryRefs refs={row.refs} head={first.head} />
                  <span className="truncate">
                    {highlight(row.subject, search?.mode === 'message' ? query : undefined)}
                  </span>
                  {row.edges.some((edge) => edge.boundary) && (
                    <span title="History boundary">↧</span>
                  )}
                </div>
                <span className="author">
                  <span className="author-name">
                    <AuthorAvatar name={row.author} hash={avatars[row.oid]} />
                    <span className="truncate">
                      {highlight(row.author, search?.mode === 'author' ? query : undefined)}
                    </span>
                  </span>
                </span>
                <code>
                  {highlight(abbr(row.oid), search?.mode === 'message' ? query : undefined)}
                </code>
                <span className="date" title={row.authoredAt}>
                  {localCommitTime(row.authoredAt)}
                </span>
              </div>
            )
          })}
        </div>
        {loading && (
          <p className="empty" role="status">
            Loading more commits…
          </p>
        )}
      </div>
    </section>
  )
}
