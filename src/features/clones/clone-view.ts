import { compareClones, type CloneGroup, type CloneObservation } from '@repoperch/contracts'
import { identity, type AnyCheckout } from '@/data/model'
import type { CloneProps } from './types'

export type Comparison = ReturnType<typeof compareClones>
export type Side = {
  item: AnyCheckout
  data?: CloneObservation
  host: string
  online: boolean
  branch: string
  observedAt?: number
  result?: Comparison
}

export function describe(
  props: CloneProps,
  item: AnyCheckout,
  branch: string,
  data?: CloneObservation,
  observedAt?: number,
): Side {
  return {
    item,
    data,
    observedAt,
    host: props.hostName(item.host),
    online: props.online(item.host),
    branch:
      branch || (data?.head.kind === 'detached' ? 'Detached HEAD' : (data?.head.branch ?? 'HEAD')),
  }
}

export function distinguish(sides: Side[]) {
  const names = sides.map((s) => s.host)
  sides.forEach((side, i) => {
    if (names.some((name, n) => n !== i && name === names[i])) {
      const repeated = sides.some(
        (other, n) => n !== i && names[n] === names[i] && other.item.name === side.item.name,
      )
      side.host += ' / ' + (repeated ? side.item.path : side.item.name)
    }
  })
}

export function groupView(props: CloneProps, group: CloneGroup) {
  const members = props.groupMembers(group.id).map((item) => ({
    item,
    member: group.members.find((m) => m.host === item.host && m.repo === item.repo)!,
  }))
  const reference =
    members.find((m) => m.item.host === props.reference) ??
    members.find((m) => m.item.host === props.current.host) ??
    members[0]
  if (!reference) return null
  const data = props.observations[identity(reference.item)]
  const branch = props.groupBranches[group.id] ?? ''
  const sides = members.map(({ item, member }) => {
    const key = identity(item)
    const side = describe(
      props,
      item,
      member.branch ?? branch,
      props.observations[key],
      props.observedAt[key],
    )
    if (
      item !== reference.item &&
      side.data &&
      data &&
      side.online &&
      props.online(reference.item.host)
    )
      side.result = compareClones(side.data, data)
    return side
  })
  // A machine can contain several independent clones, even with identical folder names.
  distinguish(sides)
  const base = sides.find((side) => side.item === reference.item)!
  const other =
    sides.find((s) => s.result && !['same', 'missing'].includes(s.result.relation)) ??
    sides.find((s) => s !== base && s.online) ??
    sides.find((s) => s !== base)
  return { group, base, sides, other, branch, name: members[0].item.name }
}
export type GroupView = NonNullable<ReturnType<typeof groupView>>

export function age(time: number, short = false) {
  const elapsed = Date.now() - time
  if (elapsed < 60_000) return short ? '<1m' : 'just now'
  const [unit, duration] =
    elapsed < 3_600_000
      ? (['minute', 60_000] as const)
      : elapsed < 86_400_000
        ? (['hour', 3_600_000] as const)
        : (['day', 86_400_000] as const)
  const value = Math.floor(elapsed / duration)
  return short ? value + unit[0] : value + ' ' + unit + (value === 1 ? '' : 's') + ' ago'
}

export function files(side: Side, detailed = false) {
  const count = side.data?.counts?.distinct
  if (side.item.bare) return 'Bare'
  if (count == null) return '—'
  if (!count) return 'Clean'
  return count + (detailed ? ' changed' : '') + (count === 1 ? ' file' : ' files')
}

export const relations = {
  same: 'Same tip',
  ahead: 'Ahead',
  behind: 'Behind',
  diverged: 'Diverged',
  unrelated: 'Unrelated',
  missing: 'No tip',
  incompatible: 'Incompatible',
  unknown: 'Unknown',
}

export function relationLabel(result: Comparison, detail = false) {
  if (
    result.relation === 'diverged' &&
    detail &&
    result.leftCount != null &&
    result.rightCount != null
  )
    return result.rightCount + ' behind, ' + result.leftCount + ' ahead'
  if (result.leftCount != null && result.relation === 'ahead') return result.leftCount + ' ahead'
  if (result.rightCount != null && result.relation === 'behind')
    return result.rightCount + ' behind'
  return relations[result.relation]
}

export function branchOptions(sides: Side[]) {
  const names = new Set(sides.flatMap((s) => s.data?.branches ?? []))
  return [
    { value: '', label: 'HEAD' },
    ...Array.from(names)
      .sort()
      .map((name) => ({ value: name, label: name })),
  ]
}
