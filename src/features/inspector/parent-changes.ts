import type { Change } from '@/data/model'
import type { Page } from '@/lib/page'

export type ParentChange = { file: Change; index: number }
export type ParentChoice = Page['parent']

export function parentSelection(parents: string[], value: ParentChoice) {
  if (parents.length < 2) return 0
  return typeof value === 'number' && value < parents.length ? value : 'all'
}

export function parentIndices(parents: string[], value: ParentChoice) {
  return value === 'all' ? parents.map((_, index) => index) : [value]
}

export function groupChanges(results: { data: Change[] | undefined }[], indices: number[]) {
  if (results.length === 1) {
    return {
      files: results[0].data ?? [],
      variants: (file: Change) => [{ file, index: indices[0] }],
    }
  }
  const paths = new Map<string, ParentChange[]>()
  results.forEach((result, position) => {
    for (const file of result.data ?? []) {
      const key = file.remote?.pathId ?? file.path
      const changes = paths.get(key) ?? []
      changes.push({ file, index: indices[position] })
      paths.set(key, changes)
    }
  })
  const files = [...paths.values()].map((changes) => changes[0].file)
  const variants = (file: Change) => paths.get(file.remote?.pathId ?? file.path)!
  return { files, variants }
}
