import { expect, test } from 'vitest'
import { cloneRepoKey, type CloneGroups, type CloneObservation } from '@forkette/contracts'
import { link, remoteChanged, repositories, suggestions, unlink } from '../src/cloneAssociations'
import { identity } from '../src/data/model'
import { mockProvider } from '../src/data/mock'

const empty: CloneGroups = { revision: 0, groups: [], dismissed: [] }
const remote = (url: string, name = 'origin') => ({ name, url })
const observe = (...remotes: CloneObservation['remotes']): CloneObservation => ({
  head: { kind: 'unborn', branch: 'main' },
  branches: [],
  objectFormat: 'sha1',
  remotes,
  counts: null,
  tip: null,
  graph: [],
  limitation: null,
})

test('matches a named fetch remote only on request when origin is present', async () => {
  const [a, b, linked] = await mockProvider().inventory(new AbortController().signal)
  const upstream = remote('github.com/owner/app', 'upstream')
  const repos = repositories([a, b, linked], {
    [identity(a)]: observe(remote('github.com/fork/app'), upstream),
    [identity(b)]: observe(upstream),
  })
  expect(repos.size).toBe(2)
  expect(repos.get(cloneRepoKey(a))?.checkouts).toEqual([a, linked])
  expect(suggestions(repos, empty, {})).toEqual([])
  const chosen = { [cloneRepoKey(a)]: 'upstream' }
  const pairs = suggestions(repos, empty, chosen)
  expect(pairs).toHaveLength(1)
  expect(pairs[0][0].remote).toBe('upstream')
  const dismissed = { ...empty, dismissed: pairs }
  expect(suggestions(new Map([...repos].reverse()), dismissed, chosen)).toEqual([])
  const renamed = repositories([a, b], {
    [identity(a)]: observe(remote(upstream.url, 'project')),
    [identity(b)]: observe(upstream),
  })
  expect(suggestions(renamed, dismissed, {})).toHaveLength(1)
})

test('extends a confirmed group without silently moving a clone when its fetch URL changes', async () => {
  const [a, b, , c] = await mockProvider().inventory(new AbortController().signal)
  const initial = observe(remote('github.com/owner/app'))
  const repos = repositories([a, b, c], {
    [identity(a)]: initial,
    [identity(b)]: initial,
    [identity(c)]: initial,
  })
  const proposed = suggestions(repos, empty, {})
  expect(proposed).toHaveLength(3)
  const pair = link(empty, proposed[0])
  const group = link(pair, suggestions(repos, pair, {})[0])
  expect(group.groups[0].members).toHaveLength(3)
  const first = group.groups[0].members[0]
  expect(remoteChanged(repos.get(cloneRepoKey(first))!, first)).toBe(false)
  const updated = repositories([a], { [identity(a)]: observe(remote('github.com/fork/app')) })
  expect(remoteChanged(updated.get(cloneRepoKey(a))!, first)).toBe(true)
  expect(unlink(group, group.groups[0].members[2])).toEqual(pair)
  expect(unlink(pair, first)).toEqual(empty)
})
