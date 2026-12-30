import type { Change } from '@/data/model'

export type ViewMode = 'Tree' | 'List' | 'Combined List'
export type FileEntry =
  { file: Change; depth: number } | { folder: string; depth: number; expanded: boolean }

const collator = new Intl.Collator(undefined, { numeric: true })

export function fileEntries(
  files: Change[],
  mode: ViewMode,
  closed: Set<string>,
  section: string,
  searching: boolean,
) {
  const sorted = [...files].sort((a, b) => collator.compare(a.path, b.path))
  const entries: FileEntry[] = []
  function visit(items: Change[], depth: number) {
    const folders = new Map<string, Change[]>()
    const leaves: Change[] = []
    for (const file of items) {
      const parts = file.path.split('/')
      if (mode !== 'Tree' || parts.length === depth + 1) leaves.push(file)
      else {
        const path = parts.slice(0, depth + 1).join('/')
        if (!folders.has(path)) folders.set(path, [])
        folders.get(path)!.push(file)
      }
    }
    for (const [folder, children] of folders) {
      const expanded = searching || !closed.has(section + '/' + folder)
      entries.push({ folder, expanded, depth })
      if (expanded) visit(children, depth + 1)
    }
    for (const file of leaves) entries.push({ file, depth })
  }
  visit(sorted, 0)
  return entries
}
