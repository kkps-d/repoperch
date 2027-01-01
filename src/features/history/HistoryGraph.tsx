import { Slider } from '@/components/ui/slider'
import { GitCommitHorizontal } from 'lucide-react'
import { EmptyState, PaneStatus, PendingState } from '@/components/ReadState'
import type { GraphRow } from '@repoperch/contracts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Action } from '@/components/controls'
import { copy, useMenu } from '@/components/Menu'
import type { HistoryPage } from '@/data/model'
import type { SearchHighlights } from '@/features/search/Search'
import { HistoryRefs } from '@/features/inspector/HistoryRefs'
import { CommitRow, rowHeight } from './CommitRow'
import type { HistoryPosition, Position } from './types'
import { useHistorySelection } from './use-history-selection'

const headerHeight = 40
export const overscan = 20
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
const x = (lane: number) => 10 + lane * 14

function graphWidth(rows: readonly GraphRow[]) {
  let lanes = 0
  for (const row of rows) {
    lanes = Math.max(lanes, row.lane, row.incoming - 1, row.outgoing - 1)
  }
  return Math.max(78, x(lanes) + 12)
}

function Lanes({ row, head, width }: { row: GraphRow; head: boolean; width: number }) {
  const center = x(row.lane)
  const color = laneColor(row.color)
  return (
    <div className="lane-window">
      <svg width={width} height={rowHeight} aria-hidden="true" fill="none" strokeWidth="2">
        {row.connected && <path d={`M${center} 0V16`} stroke={color} />}
        {row.edges.map(({ from, to, color, boundary, through }, index) => (
          <path
            key={index}
            stroke={laneColor(color)}
            strokeDasharray={boundary ? '2 2' : undefined}
            d={`M${x(from)} ${through ? 0 : 16}C${x(from)} 20 ${x(to)} 16 ${x(to)} ${boundary ? 27 : 32}`}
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
    </div>
  )
}

export function HistoryGraph({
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
  const [laneLimit, setLaneLimit] = useState(0)
  const [left, setLeft] = useState(position.left)
  const menu = useMenu()
  const [scrollRow, setScrollRow] = useState(Math.floor(position.top / rowHeight))
  const [visibleCount, setVisibleCount] = useState(0)
  const visibleStart = Math.max(0, Math.min(scrollRow, rows.length - visibleCount))
  const start = Math.max(0, visibleStart - overscan)
  const end = Math.min(rows.length, visibleStart + visibleCount + overscan)
  const selected = rows.findIndex((row) => row.oid === oid)
  const { selection, select } = useHistorySelection(rows, oid, members, canCompare, choose)
  // Later pages extend the panning range without moving the subject column.
  const initialWidth = useMemo(() => graphWidth(first.items), [first.items])
  const width = useMemo(() => graphWidth(rows), [rows])
  const maxLeft = Math.max(0, width - laneLimit)
  const offset = Math.min(left, maxLeft)
  useLayoutEffect(() => {
    if (!laneLimit) return
    position.left = offset
    if (offset !== left) setLeft(offset)
  }, [position, offset, left, laneLimit])
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    position.visited = true
    element.scrollTop = position.top
    setLeft(position.left)
    const measure = () => {
      const available = Math.max(78, Math.floor(element.clientWidth * 0.35))
      setLaneLimit(Math.min(initialWidth, available))
      setVisibleCount(Math.ceil(Math.max(0, element.clientHeight - headerHeight) / rowHeight))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [position, initialWidth])
  useLayoutEffect(() => {
    const element = list.current
    if (!element || !laneLimit || !reveal || selected < 0 || oid !== reveal.oid) return
    const offset = selected * rowHeight
    if (reveal.position) {
      element.scrollTop = reveal.position.top
      setLeft(reveal.position.left)
    } else {
      if (offset < element.scrollTop) element.scrollTop = offset
      else if (offset + rowHeight > element.scrollTop + element.clientHeight - headerHeight)
        element.scrollTop = offset + rowHeight - element.clientHeight + headerHeight
    }
    const nextRow = Math.floor(element.scrollTop / rowHeight)
    if (nextRow !== scrollRow) {
      setScrollRow(nextRow)
      return
    }
    if (!reveal.position) {
      const center = x(rows[selected].lane)
      setLeft((current) => Math.max(center + 10 - laneLimit, Math.min(current, center - 10)))
    }
    revealed(undefined)
  }, [reveal, oid, selected, revealed, rows, scrollRow, laneLimit])
  useEffect(() => {
    if (visibleCount) visible({ start: visibleStart, end: visibleStart + visibleCount })
  }, [visible, visibleCount, visibleStart])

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

  return (
    <section
      className="graph live-history"
      style={
        {
          '--commit-height': rowHeight + 'px',
          '--lane-width': laneLimit + 'px',
          '--lane-offset': -offset + 'px',
        } as React.CSSProperties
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
          <div className="lane-heading">
            <Action
              icon="commit"
              label="Reveal HEAD"
              click={() => head && choose(head)}
              disabled={!head}
            >
              Graph
            </Action>
            {laneLimit > 0 && maxLeft > 0 && (
              <Slider
                aria-label="Graph lanes"
                className="lane-slider"
                max={maxLeft}
                step={1}
                value={[offset]}
                onValueChange={([value]) => setLeft(value)}
              />
            )}
          </div>
          <span>Subject</span>
          <span className="author">Author</span>
          <span>Commit</span>
          <span className="date">Date</span>
        </div>
        {!rows.length && <EmptyState icon={GitCommitHorizontal}>No commits yet</EmptyState>}
        <div
          style={{
            height: rows.length * rowHeight,
            paddingTop: start * rowHeight,
          }}
        >
          {rows.slice(start, end).map((row, index) => {
            return (
              <CommitRow
                key={row.oid}
                id={row.oid}
                oid={row.oid}
                shortId={row.oid.slice(0, 12)}
                subject={row.subject}
                author={row.author}
                avatarHash={avatars[row.oid]}
                timestamp={row.authoredAt}
                selected={selection.has(row.oid)}
                count={hasNext ? -1 : rows.length}
                offset={start + index}
                search={search}
                lanes={<Lanes row={row} head={row.oid === head} width={width} />}
                refs={<HistoryRefs refs={row.refs} head={first.head} compact />}
                marker={
                  row.edges.some((edge) => edge.boundary) && <span title="History boundary">↧</span>
                }
                onClick={(event) => {
                  list.current?.focus()
                  select(row, start + index, event.shiftKey, event.ctrlKey || event.metaKey)
                }}
                onContextMenu={(event) => context(event, row)}
              />
            )
          })}
        </div>
        <PaneStatus>{loading && <PendingState inline>Loading more commits…</PendingState>}</PaneStatus>
      </div>
    </section>
  )
}
