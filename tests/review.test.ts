import { expect, test } from 'vitest'
import { compare } from '../src/lib/comparison'
import { fileHistory } from '../src/data/mock/file-history'
import {
  archiveFiles,
  archiveParents,
  local,
  options,
  packageChanges,
  revision,
  searchArchive,
} from '../src/data/mock/fixtures'

test('groups nearby edits and preserves the coordinates of distant changes', () => {
  const old = Array.from({ length: 30 }, (_, i) => String(i))
  const next = old.slice()
  next.splice(2, 1, 'new', 'line')
  next.splice(22, 1)
  const patch = compare(old.join('\n'), next.join('\n'), false, 1)
  expect(patch?.added).toBe(2)
  expect(patch?.removed).toBe(2)
  expect(patch?.hunks.map((hunk) => hunk.label)).toEqual(['@@ -2,3 +2,4 @@', '@@ -21,3 +22,2 @@'])
  expect(compare('', 'new\n')?.hunks[0].label).toBe('@@ -0,0 +1,1 @@')
  expect(compare('old\n', '')?.hunks[0].label).toBe('@@ -1,1 +0,0 @@')
  expect(compare('old', 'old\n')?.removed).toBe(1)
  expect(compare('a b', 'ab', true)?.hunks).toHaveLength(0)
})

test('blame keeps unchanged origins and follows a merge parent that supplied the bytes', () => {
  const entries = fileHistory(0, 0, options)
  expect(entries.map((entry) => entry.index)).toEqual([1, 3])
  expect(entries[0].owners[0]).toBe(3)
  expect(entries[0].owners[11]).toBe(1)
  expect(fileHistory(0, 0, 'src/pagination.ts')[0].index).toBe(2)
  expect(fileHistory(0, 0, 'notes.txt')).toEqual([])
})

test('agent edits leave the index alone', () => {
  const a = local(0, 0, 1)
  const b = local(0, 0, 2)
  expect(a.Staged).toEqual(b.Staged)
  expect(a.Unstaged[0].after).not.toBe(b.Unstaged[0].after)
  expect(compare(a.Unstaged[0].before, a.Unstaged[0].after)?.hunks).toHaveLength(2)
})

test('archive covers the full graph, both roots and generated file tree', () => {
  const reachable = new Set([0])
  for (const index of reachable) {
    for (const parent of archiveParents(index)) {
      if (parent <= index || parent >= 100000) {
        throw new Error(`Archive revision ${index} has invalid parent ${parent}`)
      }
      reachable.add(parent)
    }
  }
  expect(reachable.size).toBe(100000)
  expect(archiveParents(0)).toHaveLength(3)
  expect(archiveFiles()).toHaveLength(5000)
  expect(packageChanges(undefined, 99999)).toHaveLength(5000)
  expect(packageChanges(1, 0)).toHaveLength(0)
  expect(searchArchive('Path', 'component-4999.ts')).toEqual([99999])
  expect(revision(3, 99999).parents).toHaveLength(0)
})
