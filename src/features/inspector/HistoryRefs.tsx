import { Badge } from '@/components/ui/badge'
import { Icon } from '@/components/controls'
import type { Status as ApiStatus } from '@repoperch/contracts'

export function HistoryRefs({
  refs,
  head,
  compact = false,
}: {
  refs: string[]
  head: ApiStatus['head']
  compact?: boolean
}) {
  const currentRef = head.kind === 'branch' ? 'refs/heads/' + head.branch : 'HEAD'
  const primary = refs.includes(currentRef) ? currentRef : refs[0]
  const collapsed = compact && refs.length > 2
  const labels = collapsed ? [primary] : refs
  const extra = collapsed ? refs.filter((ref) => ref !== primary) : []
  return labels.map((ref) => {
    const [, kind, name] = /^refs\/(heads|remotes|tags)\/(.*)$/.exec(ref) ?? []
    const group = kind === 'tags' ? 'Tags' : kind === 'remotes' ? 'Remotes' : 'Branches'
    const current = ref === currentRef
    return (
      <Badge className={'label ' + group + (current ? ' current' : '')} key={ref} title={ref}>
        <Icon name={kind === 'tags' ? 'tag' : kind === 'remotes' ? 'remote' : 'branch'} />
        <span className="truncate">{ref === 'HEAD' ? 'Detached HEAD' : (name ?? ref)}</span>
        {extra.length > 0 && (
          <span title={extra.join('\n')} aria-label={extra.join(', ')}>
            +{extra.length}
          </span>
        )}
      </Badge>
    )
  })
}
