import { Badge } from '@/components/ui/badge'
import { Icon } from '@/components/controls'
import type { Status as ApiStatus } from '@repoperch/contracts'

export function HistoryRefs({ refs, head }: { refs: string[]; head: ApiStatus['head'] }) {
  return refs.map((ref) => {
    const [, kind, name] = /^refs\/(heads|remotes|tags)\/(.*)$/.exec(ref) ?? []
    const group = kind === 'tags' ? 'Tags' : kind === 'remotes' ? 'Remotes' : 'Branches'
    const current =
      ref === 'HEAD' || (head.kind === 'branch' && ref === 'refs/heads/' + head.branch)
    return (
      <Badge className={'label ' + group + (current ? ' current' : '')} key={ref} title={ref}>
        <Icon name={kind === 'tags' ? 'tag' : kind === 'remotes' ? 'remote' : 'branch'} />
        {ref === 'HEAD' ? 'Detached HEAD' : (name ?? ref)}
      </Badge>
    )
  })
}
