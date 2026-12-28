import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { compare } = await server.ssrLoadModule('/src/comparison.ts')
const { fileHistory } = await server.ssrLoadModule('/src/fileHistory.ts')
const { local, options, archiveFiles, packageChanges, archiveParents, searchArchive, revision } =
  await server.ssrLoadModule('/src/fixtures.ts')

test('groups nearby edits and preserves the coordinates of distant changes', () => {
  const old = Array.from({ length: 30 }, (_, i) => String(i))
  const next = old.slice()
  next.splice(2, 1, 'new', 'line')
  next.splice(22, 1)
  const patch = compare(old.join('\n'), next.join('\n'), false, 1)
  assert.equal(patch.added, 2)
  assert.equal(patch.removed, 2)
  assert.deepEqual(
    patch.hunks.map((h) => h.label),
    ['@@ -2,3 +2,4 @@', '@@ -21,3 +22,2 @@'],
  )
  assert.equal(compare('', 'new\n').hunks[0].label, '@@ -0,0 +1,1 @@')
  assert.equal(compare('old\n', '').hunks[0].label, '@@ -1,1 +0,0 @@')
  assert.equal(compare('old', 'old\n').removed, 1)
  assert.equal(compare('a b', 'ab', true).hunks.length, 0)
})
test('blame keeps unchanged origins and follows a merge parent that supplied the bytes', () => {
  const entries = fileHistory(0, 0, options)
  assert.deepEqual(
    entries.map((e) => e.index),
    [1, 3],
  )
  assert.equal(entries[0].owners[0], 3)
  assert.equal(entries[0].owners[11], 1)
  assert.equal(fileHistory(0, 0, 'src/pagination.ts')[0].index, 2)
  assert.deepEqual(fileHistory(0, 0, 'notes.txt'), [])
})
test('agent edits leave the index alone', () => {
  const a = local(0, 0, 1),
    b = local(0, 0, 2)
  assert.deepEqual(a.Staged, b.Staged)
  assert.notEqual(a.Unstaged[0].after, b.Unstaged[0].after)
  assert.equal(compare(a.Unstaged[0].before, a.Unstaged[0].after).hunks.length, 2)
})
test('archive covers the full graph, both roots and generated file tree', () => {
  const reachable = new Set([0])
  for (const index of reachable)
    for (const parent of archiveParents(index)) {
      assert(parent > index && parent < 100000)
      reachable.add(parent)
    }
  assert.equal(reachable.size, 100000)
  assert.equal(archiveParents(0).length, 3)
  assert.equal(archiveFiles().length, 5000)
  assert.equal(packageChanges(undefined, 99999).length, 5000)
  assert.equal(packageChanges(1, 0).length, 0)
  assert.deepEqual(searchArchive('Path', 'component-4999.ts'), [99999])
  assert.equal(revision(3, 99999).parents.length, 0)
})
