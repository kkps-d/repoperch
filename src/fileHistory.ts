import { archiveFiles, hasPackages, revision, type Change } from './fixtures'
import { compare, textLines } from './comparison'

export function fileHistory(target: number, start: number, path: string) {
  if (target === 3 && path.startsWith('packages/')) {
    if (!hasPackages(start)) return []
    const file = archiveFiles().find((f) => f.path === path)
    if (file) return [{ index: 99999, file: { ...file, status: 'A' }, owners: [99999] }]
  }
  const entries: { index: number; file: Change; owners: number[] }[] = []
  let index: number | undefined = start
  // Follow the parent that supplied the file when a merge kept its bytes intact.
  while (index !== undefined && index >= 0 && entries.length < 200) {
    const commit = revision(target, index)
    const after = commit.tree[path]
    const parent: number | undefined =
      commit.parents.find((n) => revision(target, n).tree[path] === after) ?? commit.parents[0]
    const before = parent === undefined ? undefined : revision(target, parent).tree[path]
    if (after !== before)
      entries.push({
        index,
        file: {
          path,
          before,
          after,
          status: after === undefined ? 'D' : before === undefined ? 'A' : 'M',
        },
        owners: [],
      })
    index = parent
    if (after !== undefined && before === undefined) break
  }
  let owners: number[] = []
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    const lines = textLines(entry.file.after)
    const next = lines.map(() => entry.index)
    const patch = compare(entry.file.before, entry.file.after)
    for (const row of patch?.rows ?? []) {
      if (!row.changed && row.old && row.next) next[row.next - 1] = owners[row.old - 1] ?? -1
    }
    owners = entry.owners = next
  }
  return entries
}
export function saveFile(file: Change) {
  const blob = new Blob([file.after ?? file.before ?? ''], { type: 'text/plain' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = file.path.split('/').at(-1)!
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
