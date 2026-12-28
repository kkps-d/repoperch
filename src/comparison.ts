import { diffArrays } from 'diff'

export function textLines(text = '') {
  return text.replaceAll('\r\n', '\n').match(/[^\n]*\n|[^\n]+$/g) ?? []
}
type Row = { old?: number; next?: number; changed: boolean }
export function compare(before = '', after = '', ignore = false, context = 3) {
  const left = textLines(before),
    right = textLines(after)
  const normalized = (s: string) => (ignore ? s.replace(/\s+/g, '') : s)
  const edits = diffArrays(left, right, {
    comparator: (a, b) => normalized(a) === normalized(b),
    timeout: 150,
  })
  if (!edits) return null
  let a = 0,
    b = 0,
    added = 0,
    removed = 0
  const rows: Row[] = []
  for (let i = 0; i < edits.length; i++) {
    const change = edits[i]
    if (!change.added && !change.removed) {
      for (let j = 0; j < change.count; j++) rows.push({ old: ++a, next: ++b, changed: false })
      continue
    }
    let minus = 0,
      plus = 0
    while (i < edits.length && (edits[i].removed || edits[i].added)) {
      const part = edits[i++]
      if (part.added) plus += part.count
      else minus += part.count
    }
    i--
    added += plus
    removed += minus
    for (let j = 0; j < Math.max(minus, plus); j++)
      rows.push({ old: j < minus ? ++a : undefined, next: j < plus ? ++b : undefined, changed: true })
  }
  const spans: { start: number; end: number }[] = []
  rows.forEach((row, i) => {
    if (!row.changed) return
    const start = Math.max(0, i - context),
      end = Math.min(rows.length, i + context + 1)
    const last = spans.at(-1)
    if (last && last.end >= start) last.end = end
    else spans.push({ start, end })
  })
  const hunks = spans.map(({ start, end }) => {
    const group = rows.slice(start, end)
    const range = (key: 'old' | 'next') => {
      const numbers = group.flatMap((r) => (r[key] ? [r[key]!] : []))
      return [numbers[0] ?? rows[start - 1]?.[key] ?? 0, numbers.length].join(',')
    }
    return { start, end, label: '@@ -' + range('old') + ' +' + range('next') + ' @@' }
  })
  return { left, right, rows, hunks, added, removed }
}
