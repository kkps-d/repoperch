import { useMenu, copy } from './Menu'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Action, Icon } from './controls'
import { archiveParents, history, refs, revision, targets } from './fixtures'

const colors = ['#70b7ff', '#ffa86a', '#b99cff', '#68d8b3', '#f29ac4', '#d4d879']
type Lane = { index: number; color: string }
function graph(target: number, scope: number | null) {
  if (targets[target].head < 0) return []
  const pending: Lane[] = []
  let color = 0
  const reachable = new Set<number>()
  if (scope !== null) {
    reachable.add(scope)
    for (const index of reachable)
      (target === 3 ? archiveParents(index) : history[index].parents).forEach((parent) => {
        if (target !== 3 || parent < 40) reachable.add(parent)
      })
  }
  const indices =
    target === 3
      ? Array.from({ length: 40 }, (_, i) => i).filter((i) => scope === null || reachable.has(i))
      : history
          .map((_, index) => index)
          .filter((index) => (target !== 1 || index !== 0) && (scope === null || reachable.has(index)))
  return indices.map((index) => {
    const commit = revision(target, index)
    const incoming = pending.slice()
    let column = pending.findIndex((lane) => lane.index === index)
    if (column < 0) {
      column = pending.length
      pending.push({ index, color: colors[color++ % colors.length] })
    }
    const node = pending.splice(column, 1)[0]
    let insert = column
    for (const [position, parent] of commit.parents.entries()) {
      if (!pending.some((lane) => lane.index === parent)) {
        pending.splice(insert++, 0, {
          index: parent,
          color: position === 0 ? node.color : colors[color++ % colors.length],
        })
      }
    }
    const edges = incoming.flatMap((lane, from) =>
      lane === node ? [] : [{ from, to: pending.indexOf(lane), color: lane.color, top: true }],
    )
    for (const parent of commit.parents) {
      const to = pending.findIndex((lane) => lane.index === parent)
      edges.push({ from: column, to, color: pending[to].color, top: false })
    }
    return { node, column, edges, connected: incoming.includes(node) }
  })
}
function archiveTail(row: ReturnType<typeof graph>[number], index: number) {
  const main = row.node.color,
    side = colors[(colors.indexOf(main) + 1) % colors.length]
  if (index === 99997)
    return {
      ...row,
      edges: [
        { from: 0, to: 0, color: main, top: false },
        { from: 0, to: 1, color: side, top: false },
      ],
    }
  if (index === 99998) return { ...row, edges: [{ from: 1, to: 0, color: side, top: true }] }
  return { ...row, node: { index, color: side }, edges: [] }
}
function Lanes({ row, head }: { row: ReturnType<typeof graph>[number]; head: boolean }) {
  const x = (lane: number) => 10 + lane * 14
  const center = x(row.column)
  return (
    <svg className="lanes" width="78" height="26" aria-hidden="true" fill="none" strokeWidth="2">
      {row.connected && <path d={`M${center} 0V13`} stroke={row.node.color} />}
      {row.edges.map(({ from, to, top, color }, index) => (
        <path
          key={index}
          stroke={color}
          d={`M${x(from)} ${top ? 0 : 13}C${x(from)} 17 ${x(to)} 14 ${x(to)} 26`}
        />
      ))}
      {head && <circle cx={center} cy="13" r="8" stroke={row.node.color} strokeWidth="1" />}
      <circle
        cx={center}
        cy="13"
        r={row.edges.filter((edge) => !edge.top).length > 1 ? 5 : 3}
        stroke={row.node.color}
        fill={row.edges.filter((edge) => !edge.top).length > 1 ? '#15191f' : row.node.color}
      />
    </svg>
  )
}
type Props = {
  target: number
  selected: number[]
  scope: number | null
  clearScope: () => void
  select: (indices: number[]) => void
  reveal: (name: string) => void
  refContext: (event: React.MouseEvent, ref: ReturnType<typeof refs>[number]) => void
  compareLocal?: (index: number) => void
  inspect: (tab: string) => void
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
  const rows = useMemo(() => graph(target, scope), [target, scope])
  // Scope can skip siblings in the first block. Later blocks share the same topology.
  const first = target === 3 ? 40 - rows.length : 0
  const count = target === 3 ? 100000 - first : rows.length
  const start = Math.max(0, Math.min(scrollRow, count - visibleCount) - 20)
  const end = Math.min(count, start + visibleCount + 40)
  const head = targets[target].head
  const labels = refs(target)
  const active = selected.at(-1)
  const position = (index: number) =>
    target === 3 && index >= 40 ? index - first : rows.findIndex((row) => row.node.index === index)
  const indexAt = (offset: number) =>
    target === 3 && offset >= rows.length ? first + offset : rows[offset].node.index
  useLayoutEffect(() => {
    const element = list.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      setVisibleCount(Math.ceil(element.clientHeight / 26))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const element = list.current
    if (!element || active === undefined || position(active) < 0) return
    if (selected.length === 1) anchor.current = active
    const offset = position(active) * 26
    if (offset < element.scrollTop) element.scrollTop = offset
    else if (offset + 26 > element.scrollTop + element.clientHeight)
      element.scrollTop = offset + 26 - element.clientHeight
    setScrollRow(Math.floor(element.scrollTop / 26))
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
    const commit = revision(target, index)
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
            ['Copy Commit SHAs', () => copy(ids.map((id) => revision(target, id).id).join('\\n'))],
          ],
      list.current!,
    )
  }
  return (
    <section className="graph">
      {scope !== null && (
        <button className="scope" onClick={clearScope}>
          Scope · {labels.find((ref) => ref.tip === scope)?.name} <Icon name="close" />
        </button>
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
        onScroll={(event) => setScrollRow(Math.floor(event.currentTarget.scrollTop / 26))}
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
        <div style={{ height: count * 26, paddingTop: start * 26 }}>
          {Array.from({ length: end - start }, (_, i) => {
            const offset = start + i
            const index = indexAt(offset)
            const commit = revision(target, index)
            const template = rows[offset] ?? rows[rows.length - 20 + (index % 20)]
            const row = target === 3 && index >= 99997 ? archiveTail(template, index) : template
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
                      <button
                        key={ref.name}
                        onContextMenu={(event) => refContext(event, ref)}
                        className={
                          'label ' + ref.group + (ref.name === targets[target].branch ? ' current' : '')
                        }
                        onClick={(event) => {
                          event.stopPropagation()
                          reveal(ref.name)
                        }}
                      >
                        <Icon
                          name={
                            ref.group === 'Tags' ? 'tag' : ref.group === 'Remotes' ? 'remote' : 'branch'
                          }
                        />
                        {ref.name}
                      </button>
                    ))}
                  <span className="truncate">{commit.subject}</span>
                  {commit.body && <Icon name="more" />}
                </div>
                <span className="author truncate">{commit.author}</span>
                <code>{commit.id.slice(0, 7)}</code>
                <span className="date">{commit.date}</span>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
