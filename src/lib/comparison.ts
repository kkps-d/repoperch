import { diffArrays } from 'diff'
import type { Diff } from '@repoperch/contracts'

export function textLines(text = '') {
  return text.replaceAll('\r\n', '\n').match(/[^\n]*\n|[^\n]+$/g) ?? []
}
type Row = { old?: number; next?: number; changed: boolean }

// Keep the server's hunk boundaries and line numbers, including omitted ranges.
export function fromHunks(diff: Diff, whole: boolean) {
  const left = whole ? textLines(diff.before ?? '') : []
  const right = whole ? textLines(diff.after ?? '') : []
  const rows: Row[] = []
  let added = 0
  let removed = 0
  let previousOld = 0
  let previousNew = 0
  function unchanged(oldEnd: number, newEnd: number) {
    while (previousOld < oldEnd && previousNew < newEnd) {
      rows.push({ old: ++previousOld, next: ++previousNew, changed: false })
    }
  }
  const hunks = diff.hunks.map(({ oldStart, newStart, lines }) => {
    if (whole) {
      const oldEnd = lines.some((line) => line.oldLine !== null) ? oldStart - 1 : oldStart
      const newEnd = lines.some((line) => line.newLine !== null) ? newStart - 1 : newStart
      unchanged(oldEnd, newEnd)
    }
    const start = rows.length
    let oldCount = 0
    let newCount = 0
    let deletes: number[] = []
    let inserts: number[] = []
    function flush() {
      for (let i = 0; i < Math.max(deletes.length, inserts.length); i++) {
        rows.push({ old: deletes[i], next: inserts[i], changed: true })
      }
      deletes = []
      inserts = []
    }
    for (const line of lines) {
      const text = line.text + (line.ending === 'none' ? '' : '\n')
      const old = line.oldLine ?? undefined
      const next = line.newLine ?? undefined
      if (old) {
        previousOld = old
        left[old - 1] = text
        oldCount++
      }
      if (next) {
        previousNew = next
        right[next - 1] = text
        newCount++
      }
      if (line.kind === 'context') {
        flush()
        rows.push({ old, next, changed: false })
      } else if (line.kind === 'add' && next) {
        inserts.push(next)
        added++
      } else if (line.kind === 'delete' && old) {
        deletes.push(old)
        removed++
      }
    }
    flush()
    const label = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`
    return { start, end: rows.length, label }
  })
  if (whole) unchanged(left.length, right.length)
  return { left, right, rows, hunks, added, removed }
}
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
      rows.push({
        old: j < minus ? ++a : undefined,
        next: j < plus ? ++b : undefined,
        changed: true,
      })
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
    return {
      start,
      end,
      label: '@@ -' + range('old') + ' +' + range('next') + ' @@',
    }
  })
  return { left, right, rows, hunks, added, removed }
}
