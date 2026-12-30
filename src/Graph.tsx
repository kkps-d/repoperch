import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { localCommitTime } from '@/lib/utils'
import { AuthorAvatar } from './AuthorAvatar'
import type { Page } from './workspace'
import { useMenu, copy } from './Menu'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Action, Icon } from './controls'
import type { Checkout, GraphRow, Ref } from './data/model'

const rowHeight = 32

function Lanes({ row, head }: { row: GraphRow; head: boolean }) {
  const x = (lane: number) => 10 + lane * 14
  const center = x(row.column)
  return (
    <svg
      className="lanes"
      width="78"
      height={rowHeight}
      aria-hidden="true"
      fill="none"
      strokeWidth="2"
    >
      {row.connected && <path d={`M${center} 0V16`} stroke={row.node.color} />}
      {row.edges.map(({ from, to, top, color }, index) => (
        <path
          key={index}
          stroke={color}
          d={`M${x(from)} ${top ? 0 : 16}C${x(from)} 21 ${x(to)} 17 ${x(to)} 32`}
        />
      ))}
      {head && <circle cx={center} cy="16" r="8" stroke={row.node.color} strokeWidth="1" />}
      <circle
        cx={center}
        cy="16"
        r={row.edges.filter((edge) => !edge.top).length > 1 ? 5 : 3}
        stroke={row.node.color}
        fill={
          row.edges.filter((edge) => !edge.top).length > 1 ? 'var(--background)' : row.node.color
        }
      />
    </svg>
  )
}
type Props = {
  target: Checkout
  selected: number[]
  scope: number | null
  clearScope: () => void
  select: (indices: number[]) => void
  reveal: (name: string) => void
  refContext: (event: React.MouseEvent, ref: Ref) => void
  compareLocal?: (index: number) => void
  inspect: (tab: Page['tab']) => void
  preview: () => void
}
export function Graph({
  target,
  selected,
  scope,
  clearScope,
  select,
  reveal,
  preview,
  inspect,
  refContext,
  compareLocal,
}: Props) {
  const menu = useMenu()
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef(selected[0])
  const [scrollRow, setScrollRow] = useState(0)
  const [visibleCount, setVisibleCount] = useState(40)
  const rows = useMemo(() => target.graph(scope), [target, scope])
  const { count, indexAt, position } = rows
  const start = Math.max(0, Math.min(scrollRow, count - visibleCount) - 20)
  const end = Math.min(count, start + visibleCount + 40)
  const head = target.head
  const labels = target.refs
  const active = selected.at(-1)
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      setVisibleCount(Math.ceil(element.clientHeight / rowHeight))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const element = list.current
    if (!element || active === undefined || position(active) < 0) return
    if (selected.length === 1) anchor.current = active
    const offset = position(active) * rowHeight
    if (offset < element.scrollTop) element.scrollTop = offset
    else if (offset + rowHeight > element.scrollTop + element.clientHeight)
      element.scrollTop = offset + rowHeight - element.clientHeight
    setScrollRow(Math.floor(element.scrollTop / rowHeight))
  }, [active, rows, selected.length])
  function choose(index: number, shift: boolean, toggle: boolean) {
    if (shift && position(anchor.current) >= 0) {
      const from = position(anchor.current),
        to = position(index)
      const range = Array.from({ length: Math.abs(to - from) + 1 }, (_, i) =>
        indexAt(from + (to < from ? -i : i)),
      )
      select(range)
    } else {
      anchor.current = index
      if (toggle && selected.includes(index)) {
        if (selected.length > 1) select(selected.filter((value) => value !== index))
      } else select(toggle ? [...selected, index] : [index])
    }
  }
  function context(event: React.MouseEvent, index: number) {
    const ids = selected.includes(index) ? selected : [index]
    if (ids !== selected) choose(index, false, false)
    const commit = target.revision(index)
    menu(
      event,
      ids.length === 1
        ? [
            ['Open Commit', () => inspect('Commit')],
            ['Show Changes', () => inspect('Changes')],
            !!compareLocal && ['Compare to Local Changes', () => compareLocal(index)],
            ['Show File Tree', () => inspect('File Tree')],
            index !== head &&
              head >= 0 && [
                'Compare with HEAD',
                () => {
                  clearScope()
                  select([head, index])
                },
              ],
            null,
            ['Copy Subject', () => copy(commit.subject)],
            ['Copy Commit SHA', () => copy(commit.id)],
            [
              'Copy Commit Info',
              () =>
                copy(
                  [commit.id, commit.author, commit.date, '', commit.subject, commit.body]
                    .filter((x) => x !== undefined)
                    .join('\\n'),
                ),
            ],
          ]
        : [
            ids.length === 2 && ['Swap', () => select([...ids].reverse())],
            ['Copy Commit SHAs', () => copy(ids.map((id) => target.revision(id).id).join('\\n'))],
          ],
      list.current!,
    )
  }
  return (
    <section
      className="graph"
      style={{ '--commit-height': rowHeight + 'px' } as React.CSSProperties}
    >
      {scope !== null && (
        <Button className="scope" onClick={clearScope}>
          Scope · {labels.find((ref) => ref.tip === scope)?.name} <Icon name="close" />
        </Button>
      )}
      <div className="columns header">
        <Action
          icon="commit"
          label="Reveal HEAD"
          click={() => {
            clearScope()
            select([head])
          }}
          disabled={head < 0}
        >
          Graph
        </Action>
        <span>Subject</span>
        <span className="author">Author</span>
        <span>Commit</span>
        <span className="date">Date</span>
      </div>
      <div
        className="graph-scroll scroll"
        ref={list}
        tabIndex={0}
        role="listbox"
        aria-label="Commit history"
        aria-multiselectable="true"
        aria-activedescendant={
          active !== undefined && position(active) >= start && position(active) < end
            ? 'commit-' + active
            : undefined
        }
        onContextMenu={(event) => {
          if (active !== undefined && event.target === event.currentTarget) context(event, active)
        }}
        onScroll={(event) => setScrollRow(Math.floor(event.currentTarget.scrollTop / rowHeight))}
        onKeyDown={(event) => {
          if (!count || event.target !== event.currentTarget) return
          if (
            (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) &&
            active !== undefined
          ) {
            event.preventDefault()
            const row = document.getElementById('commit-' + active)
            const box = (row ?? event.currentTarget).getBoundingClientRect()
            ;(row ?? event.currentTarget).dispatchEvent(
              new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                clientX: box.left + 80,
                clientY: box.bottom,
              }),
            )
            return
          }
          if (event.key === ' ') {
            event.preventDefault()
            preview()
          }
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const offset =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? count - 1
                : position(active!) + (event.key === 'ArrowUp' ? -1 : 1)
          if (offset >= 0 && offset < count) choose(indexAt(offset), event.shiftKey, false)
        }}
      >
        {!count && <p className="empty">No commits yet</p>}
        <div style={{ height: count * rowHeight, paddingTop: start * rowHeight }}>
          {Array.from({ length: end - start }, (_, i) => {
            const offset = start + i
            const index = indexAt(offset)
            const commit = target.revision(index)
            const row = rows.rowAt(offset)
            return (
              <div
                key={index}
                id={'commit-' + index}
                role="option"
                aria-selected={selected.includes(index)}
                aria-setsize={count}
                aria-posinset={offset + 1}
                className="columns commit-row"
                title={commit.subject + ' · ' + commit.author + ' · ' + commit.id}
                onClick={(event) => {
                  list.current?.focus()
                  choose(index, event.shiftKey, event.ctrlKey || event.metaKey)
                }}
                onContextMenu={(event) => context(event, index)}
              >
                <Lanes row={row} head={head === index} />
                <div className="subject">
                  {labels
                    .filter((ref) => ref.tip === index && ref.group !== 'Stashes')
                    .map((ref) => (
                      <Badge asChild key={ref.name}>
                        <button
                          onContextMenu={(event) => refContext(event, ref)}
                          className={
                            'label ' + ref.group + (ref.name === target.branch ? ' current' : '')
                          }
                          onClick={(event) => {
                            event.stopPropagation()
                            reveal(ref.name)
                          }}
                        >
                          <Icon
                            name={
                              ref.group === 'Tags'
                                ? 'tag'
                                : ref.group === 'Remotes'
                                  ? 'remote'
                                  : 'branch'
                            }
                          />
                          {ref.name}
                        </button>
                      </Badge>
                    ))}
                  <span className="truncate">{commit.subject}</span>
                  {commit.body && <Icon name="more" />}
                </div>
                <span className="author">
                  <span className="author-name">
                    <AuthorAvatar name={commit.author} />
                    <span className="truncate">{commit.author}</span>
                  </span>
                </span>
                <code>{commit.id.slice(0, 7)}</code>
                <span className="date" title={commit.date + ' UTC'}>
                  {localCommitTime(commit.date.replace(' ', 'T') + 'Z')}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
