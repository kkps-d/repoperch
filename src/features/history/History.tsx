import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useAvatarHashes } from '@/components/AuthorAvatar'
import { Divider } from '@/components/controls'
import { ApiError } from '@/data/api'
import type { HistoryPage, LiveCheckout } from '@/data/model'
import {
  compareQuery,
  commitQuery,
  historyHeadQuery,
  historyQuery,
  targetKey,
} from '@/data/queries'
import { copy } from '@/components/Menu'
import { PaneStatus, PendingState, ReadState } from '@/components/ReadState'
import type { SearchHighlights } from '@/features/search/Search'
import type { ReviewProps } from '@/features/changes/types'
import { LiveInspector } from '@/features/inspector/LiveInspector'
import { swapComparison } from '@/lib/page'
import { HistoryGraph, overscan } from './HistoryGraph'
import type { HistoryPosition, Position } from './types'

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
}: ReviewProps & {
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
      <PaneStatus>
        {newer && (
          <div className="banner history-banner new-history-banner" role="status">
            Repository references changed
            <Button onClick={() => void restart(newer)} disabled={restarting}>
              Show new history
            </Button>
          </div>
        )}
        {tip.isFetching && !tip.isError && (
          <PendingState inline>Checking for new history…</PendingState>
        )}
        {tip.isError && <ReadState cached result={tip} label="new history" />}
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
      </PaneStatus>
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
