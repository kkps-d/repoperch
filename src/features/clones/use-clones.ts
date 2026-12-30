import { useState, useEffect } from 'react'
import { type QueryClient, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  cloneGroupsSchema,
  cloneRepoKey,
  type CloneGroups,
  type CloneObservation,
} from '@repoperch/contracts'
import { request } from '@/data/api'
import { readClone } from '@/data/clones'
import { identity, type AnyCheckout } from '@/data/model'
import { targetKey } from '@/data/queries'
import type { Account } from '@/features/session/Session'
import type { CloneProps } from './types'

const empty: CloneGroups = { revision: 0, groups: [], dismissed: [] }
function initialGroups(key: string, demo: boolean): CloneGroups {
  try {
    const stored = localStorage.getItem(key)
    if (stored) return cloneGroupsSchema.parse(JSON.parse(stored))
  } catch {
    /* A damaged local preference must not block checkout access. */
  }
  if (!demo) return empty
  return {
    ...empty,
    groups: [
      {
        id: 'atlas',
        members: ['forge', 'studio'].map((host) => ({
          host,
          repo: 'atlas',
          branch: null,
          remote: 'origin',
          match: 'github.com/example/atlas',
        })),
      },
    ],
  }
}

// A standalone registration belongs to a worktree. Links belong to its repository,
// so keep them until the final registered worktree for that repository is gone.
export function pruneLocalClones(client: QueryClient, namespace: string, checkouts: AnyCheckout[]) {
  const key = ['clone-groups', namespace]
  const pref = 'repoperch.' + namespace + '.clones'
  const state = client.getQueryData<CloneGroups>(key) ?? initialGroups(pref, false)
  const active = new Set(checkouts.map(cloneRepoKey))
  const registered = (item: Pick<AnyCheckout, 'host' | 'repo'>) => active.has(cloneRepoKey(item))
  const groups = state.groups
    .map((group) => ({
      ...group,
      members: group.members.filter(registered),
    }))
    .filter((group) => group.members.length >= 2)
  const dismissed = state.dismissed.filter((pair) => pair.every(registered))
  if (
    groups.length === state.groups.length &&
    dismissed.length === state.dismissed.length &&
    groups.every((group, i) => group.members.length === state.groups[i].members.length)
  )
    return
  const updated = { revision: state.revision + 1, groups, dismissed }
  client.setQueryData(key, updated)
  try {
    localStorage.setItem(pref, JSON.stringify(updated))
  } catch {
    // Browser storage may be unavailable. The current tab still drops missing links.
  }
}

type Pair = {
  ids: [string, string]
  branches: [string, string]
  revision: number
}
type View = 'checkout' | 'compare' | 'overview'
type Options = Pick<CloneProps, 'current' | 'checkouts' | 'open' | 'hostName' | 'online'> & {
  namespace: string
  account?: Account
  direct: boolean
  noTabs: boolean
  focus: (item: AnyCheckout) => void
}
function startup(key: string) {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

export function useClones({
  current,
  checkouts,
  namespace,
  account,
  open,
  online,
  hostName,
  direct,
  noTabs,
  focus,
}: Options) {
  const client = useQueryClient()
  const pref = 'repoperch.' + namespace + '.clones'
  const [start, setStart] = useState(() => startup(pref + '.startup'))
  const [selectedView, setView] = useState<View>(() => (start && !direct ? 'overview' : 'checkout'))
  const view = noTabs && selectedView === 'checkout' ? 'overview' : selectedView
  useEffect(() => {
    function back() {
      setView('checkout')
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  const [managing, setManaging] = useState(false)
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (view === 'overview') setMenu(false)
  }, [view])
  const [base, setReference] = useState('')
  const [branchById, setGroupBranches] = useState<Record<string, string>>({})
  const [savedPair, select] = useState<Pair>()
  const groupKey = ['clone-groups', namespace]
  const config = useQuery({
    queryKey: groupKey,
    queryFn: async ({ signal }) =>
      account
        ? (await request('/clone-groups', cloneGroupsSchema, { signal })).data
        : initialGroups(pref, namespace === 'mock'),
    initialData: account ? undefined : () => initialGroups(pref, namespace === 'mock'),
    refetchInterval: account ? 30000 : false,
    refetchOnWindowFocus: account ? 'always' : false,
  })
  const groups = config.data ?? empty
  const selection = savedPair?.revision === groups.revision ? savedPair : undefined
  async function save(next: CloneGroups) {
    await client.cancelQueries({ queryKey: groupKey })
    try {
      const updated = account
        ? (
            await request('/clone-groups', cloneGroupsSchema, {
              method: 'PUT',
              csrf: account.csrfToken,
              body: JSON.stringify(next),
            })
          ).data
        : cloneGroupsSchema.parse({ ...next, revision: next.revision + 1 })
      if (!account) localStorage.setItem(pref, JSON.stringify(updated))
      client.setQueryData(groupKey, updated)
    } catch (error) {
      void config.refetch()
      throw error
    }
  }
  const byId = new Map(checkouts.map((item) => [identity(item), item]))
  const repos = new Map(
    checkouts
      .slice()
      .reverse()
      .map((item) => [cloneRepoKey(item), item]),
  )
  repos.set(cloneRepoKey(current), current)
  const byRepo = new Map(
    groups.groups.flatMap((group) =>
      group.members.map((member) => [cloneRepoKey(member), { group, member }] as const),
    ),
  )
  const membersByGroup = new Map(
    groups.groups.map((g) => [g.id, g.members.flatMap((m) => repos.get(cloneRepoKey(m)) ?? [])]),
  )
  const groupMembers = (id: string) => membersByGroup.get(id) ?? []
  const currentGroup = byRepo.get(cloneRepoKey(current))?.group
  const reference = [...repos.values()].some((c) => c.host === base && byRepo.has(cloneRepoKey(c)))
    ? base
    : currentGroup
      ? current.host
      : (groupMembers(groups.groups[0]?.id ?? '')[0]?.host ?? current.host)
  const shown = groups.groups.filter((g) => view === 'overview' || g === currentGroup)
  const candidates = new Set(shown.flatMap((g) => groupMembers(g.id)))
  const visible = checkouts.filter(
    (c) =>
      managing || candidates.has(c) || (view === 'compare' && selection?.ids.includes(identity(c))),
  )
  const query = (item: AnyCheckout, branch: string | undefined) => ({
    queryKey: [...targetKey(item), 'clones', branch ?? null],
    queryFn: ({ signal }: { signal: AbortSignal }) => readClone(item, branch, signal, client),
    enabled: online(item.host),
    staleTime: 5000,
    refetchInterval: menu || view !== 'checkout' || managing ? 15000 : 60000,
  })
  // Resolve branch names first. An absent branch must never silently compare against a different HEAD.
  const leaders = shown.flatMap((g) => {
    const members = groupMembers(g.id)
    const lead =
      members.find((m) => m.host === reference) ??
      members.find((m) => m.host === current.host) ??
      members[0]
    return lead ? [{ group: g, lead }] : []
  })
  const metadata = useQueries({
    queries: leaders.map(({ lead }) => query(lead, undefined)),
  })
  const groupBranches: Record<string, string> = Object.create(null)
  for (const [index, { group }] of leaders.entries()) {
    const lead = leaders[index].lead
    const head = metadata[index].data?.head
    const mapped = byRepo.get(cloneRepoKey(lead))?.member.branch
    const override = Object.hasOwn(branchById, group.id) ? branchById[group.id] : undefined
    if (override !== undefined || mapped || head)
      groupBranches[group.id] =
        override ?? mapped ?? (head?.kind === 'detached' ? '' : (head?.branch ?? ''))
  }
  const branchFor = (item: AnyCheckout) => {
    const key = byRepo.get(cloneRepoKey(item))
    return key ? (key.member.branch ?? groupBranches[key.group.id]) : undefined
  }
  const reads = useQueries({
    queries: visible.map((item) => {
      const branch = candidates.has(item) ? branchFor(item) : undefined
      const waitingForReference = branch === undefined && candidates.has(item)
      const options = query(item, branch)
      return { ...options, enabled: options.enabled && !waitingForReference }
    }),
  })
  const observations: CloneProps['observations'] = Object.create(null)
  const observedAt: CloneProps['observedAt'] = Object.create(null)
  visible.forEach((item, n) => {
    const result = reads[n]
    observations[identity(item)] =
      (result.isError && online(item.host)) ||
      (candidates.has(item) && branchFor(item) === undefined)
        ? undefined
        : result.data
    observedAt[identity(item)] = result.dataUpdatedAt
  })
  const linked = groupMembers(currentGroup?.id ?? '').find(
    (c) => cloneRepoKey(c) !== cloneRepoKey(current),
  )
  const defaultPair = linked ? ([current, linked] as [AnyCheckout, AnyCheckout]) : null
  const [a, b] = selection?.ids.map((id) => byId.get(id)) ?? []
  const pair: [AnyCheckout, AnyCheckout] | null = a && b ? [a, b] : defaultPair
  const branches: [string, string] =
    a && b && selection
      ? selection.branches
      : [branchFor(current) ?? '', linked ? (branchFor(linked) ?? '') : '']
  const pairReads = useQueries({
    queries: view === 'compare' && pair ? pair.map((item, n) => query(item, branches[n])) : [],
  })
  const pairData = (n: number): CloneObservation | undefined =>
    pairReads[n]?.isError && pair && online(pair[n].host) ? undefined : pairReads[n]?.data
  function choose(left: AnyCheckout, right: AnyCheckout, selected: [string, string]) {
    select({
      ids: [identity(left), identity(right)],
      branches: selected,
      revision: groups.revision,
    })
  }
  function compare(left: AnyCheckout, right: AnyCheckout) {
    const head = observations[identity(left)]?.head
    const branch = branchFor(left) ?? (head && head.kind !== 'detached' ? head.branch : '')
    choose(left, right, [branch, branchFor(right) ?? branch])
    setManaging(false)
    focus(left)
    setView('compare')
  }
  function refresh() {
    void config.refetch()
    void client.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'checkout' && q.queryKey[3] === 'clones',
    })
  }
  const results = [...metadata, ...reads, ...pairReads]
  const failed = results.find((r) => r.isError)
  const props: CloneProps = {
    checkouts,
    current,
    hostName,
    online,
    groups,
    groupMembers,
    observations,
    observedAt,
    reference,
    setReference,
    groupBranches,
    setGroupBranch: (id, branch) => setGroupBranches((old) => ({ ...old, [id]: branch })),
    manage: () => setManaging(true),
    open,
    compare,
    refresh,
    overview: () => setView('overview'),
    startup: start,
    setStartup: (on) => {
      setStart(on)
      try {
        localStorage.setItem(pref + '.startup', String(on))
      } catch {
        /* Session only */
      }
    },
    pair,
    branches,
    setBranches: (next) => {
      if (pair) choose(...pair, next)
    },
    pairData: [pairData(0), pairData(1)],
    pairObservedAt: [pairReads[0]?.dataUpdatedAt, pairReads[1]?.dataUpdatedAt],
    swap: () => {
      if (pair) choose(pair[1], pair[0], [branches[1], branches[0]])
    },
    onMenuOpen: setMenu,
    loading: config.isLoading || results.some((r) => r.isLoading),
    error: config.error?.message ?? failed?.error?.message ?? '',
  }
  return {
    props,
    view,
    managing,
    save,
    close: () => setManaging(false),
    exit: () => setView('checkout'),
    showCompare: () => {
      if (!pair || !pair.includes(current)) select(undefined)
      setView('compare')
    },
  }
}
