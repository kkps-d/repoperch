import {
  cloneRepoKey,
  type CloneGroups,
  type CloneMember,
  type CloneObservation,
  type ClonePair,
} from '@repoperch/contracts'
import { identity, type AnyCheckout } from '@/data/model'

type Remote = CloneObservation['remotes'][number]
type Repository = Pick<CloneMember, 'host' | 'repo'>
export type CloneRepository = {
  key: string
  checkouts: AnyCheckout[]
  observation?: CloneObservation
}

export function repositories(
  checkouts: AnyCheckout[],
  observations: Record<string, CloneObservation | undefined>,
) {
  const repos = new Map<string, CloneRepository>()
  for (const checkout of checkouts) {
    const key = cloneRepoKey(checkout)
    const repo = repos.get(key) ?? { key, checkouts: [] }
    repo.checkouts.push(checkout)
    repo.observation ??= observations[identity(checkout)]
    repos.set(key, repo)
  }
  return repos
}

export function remoteChoices(repo: CloneRepository, selected?: string | null) {
  const remotes = repo.observation?.remotes ?? []
  const name = selected ?? (remotes.some(({ name }) => name === 'origin') ? 'origin' : null)
  return name ? remotes.filter((remote) => remote.name === name) : remotes
}

export function member(repo: CloneRepository, remote?: Remote): CloneMember {
  const { host, repo: id } = repo.checkouts[0]
  return { host, repo: id, branch: null, remote: remote?.name ?? null, match: remote?.url ?? null }
}

export function groupFor(state: CloneGroups, repo: Repository) {
  return state.groups.find((group) =>
    group.members.some((item) => cloneRepoKey(item) === cloneRepoKey(repo)),
  )
}

export function canLink(state: CloneGroups, left: Repository, right: Repository) {
  return (
    cloneRepoKey(left) !== cloneRepoKey(right) && !(groupFor(state, left) && groupFor(state, right))
  )
}

function sameMatch(a: CloneMember, b: CloneMember) {
  return cloneRepoKey(a) === cloneRepoKey(b) && a.remote === b.remote && a.match === b.match
}

export function suggestions(
  repos: Map<string, CloneRepository>,
  state: CloneGroups,
  selected: Record<string, string>,
): ClonePair[] {
  const matches = new Map<string, CloneMember[]>()
  const linked = new Map(
    state.groups.flatMap(({ members }) =>
      members.map((item) => [cloneRepoKey(item), item] as const),
    ),
  )
  const suggestions: ClonePair[] = []
  for (const repo of repos.values()) {
    for (const remote of remoteChoices(repo, selected[repo.key] ?? linked.get(repo.key)?.remote)) {
      const current = member(repo, remote)
      const candidates = matches.get(remote.url) ?? []
      for (const other of candidates) {
        if (
          cloneRepoKey(other) === repo.key ||
          (linked.has(repo.key) && linked.has(cloneRepoKey(other)))
        )
          continue
        if (
          state.dismissed.some(
            ([a, b]) =>
              (sameMatch(a, other) && sameMatch(b, current)) ||
              (sameMatch(a, current) && sameMatch(b, other)),
          )
        )
          continue
        suggestions.push([other, current])
      }
      candidates.push(current)
      matches.set(remote.url, candidates)
    }
  }
  return suggestions
}

export function link(state: CloneGroups, pair: ClonePair): CloneGroups {
  const [a, b] = pair
  const group = groupFor(state, a) ?? groupFor(state, b)
  const groups = group
    ? state.groups.map((item) =>
        item === group ? { ...item, members: [...item.members, groupFor(state, a) ? b : a] } : item,
      )
    : [...state.groups, { id: crypto.randomUUID(), members: pair }]
  return { ...state, groups }
}

export function unlink(state: CloneGroups, member: CloneMember): CloneGroups {
  const groups = state.groups
    .map(({ id, members }) => ({ id, members: members.filter((item) => item !== member) }))
    .filter(({ members }) => members.length >= 2)
  return { ...state, groups }
}

export function remoteChanged(repo: CloneRepository, item: CloneMember) {
  if (!repo.observation) return false
  const choices = remoteChoices(repo, item.remote)
  return item.match ? !choices.some(({ url }) => url === item.match) : choices.length > 0
}
