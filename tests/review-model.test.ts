import { expect, test } from 'vitest'
import { fileEntries } from '../src/features/changes/file-entries'
import {
  groupChanges,
  parentIndices,
  parentSelection,
} from '../src/features/inspector/parent-changes'

test('tree expansion is section-specific and searching reveals collapsed matches', () => {
  const a = { path: 'src/file10', status: 'Modified' }
  const b = { path: 'src/file2', status: 'Added' }
  const closed = new Set(['Staged/src'])
  const tree = (section: string, search = false) =>
    fileEntries([a, b], 'Tree', closed, section, search)
  expect(tree('Staged')).toEqual([{ folder: 'src', depth: 0, expanded: false }])
  expect(tree('Unstaged')).toEqual([
    { folder: 'src', depth: 0, expanded: true },
    { file: b, depth: 1 },
    { file: a, depth: 1 },
  ])
  expect(tree('Staged', true)).toEqual(tree('Unstaged'))
  expect(tree('Staged')).toHaveLength(1)
})

test('merge review keeps the actual parent index for each variant of a shared path', () => {
  const parents = ['a', 'b', 'c']
  const first = { path: 'shared', status: 'Added' }
  const third = { path: 'shared', status: 'Modified' }
  const all = parentSelection(parents, 3)
  expect(all).toBe('all')
  const grouped = groupChanges(
    [{ data: [first] }, { data: undefined }, { data: [third] }],
    parentIndices(parents, all),
  )
  expect(grouped.files).toEqual([first])
  expect(grouped.variants(first)).toEqual([
    { file: first, index: 0 },
    { file: third, index: 2 },
  ])
  const single = groupChanges([{ data: [third] }], parentIndices(parents, 2))
  expect(single.variants(third)).toEqual([{ file: third, index: 2 }])
  expect(parentSelection(['a'], 'all')).toBe(0)
})
