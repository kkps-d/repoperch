import { archiveParents, history, revision, targets } from '../fixtures'

const colors = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
]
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
          .filter(
            (index) => (target !== 1 || index !== 0) && (scope === null || reachable.has(index)),
          )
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

export function mockGraph(target: number, scope: number | null) {
  const rows = graph(target, scope)
  const archive = target === 3
  const first = archive ? 40 - rows.length : 0
  const indexAt = (offset: number) =>
    archive && offset >= rows.length ? first + offset : rows[offset].node.index
  return {
    count: archive ? 100000 - first : rows.length,
    indexAt,
    position: (index: number) =>
      archive && index >= 40 ? index - first : rows.findIndex((row) => row.node.index === index),
    rowAt(offset: number) {
      const index = indexAt(offset)
      const template = rows[offset] ?? rows[rows.length - 20 + (index % 20)]
      const row =
        template.node.index === index
          ? template
          : { ...template, node: { ...template.node, index } }
      return archive && index >= 99997 ? archiveTail(row, index) : row
    },
  }
}
