import { useQuery } from '@tanstack/react-query'
import type { Commit } from '@repoperch/contracts'
import { initials } from '@/components/AuthorAvatar'
import type { LiveCheckout } from '@/data/model'
import { commitQuery } from '@/data/queries'

export function ComparisonCommit({
  side,
  oid,
  target,
  generation,
  renewal,
  row,
}: {
  side: 'From' | 'To'
  oid: string
  target: LiveCheckout
  generation: string
  renewal: number
  row?: Commit
}) {
  const detail = useQuery({
    ...commitQuery(target, generation, oid, renewal),
    enabled: !row,
  })
  const commit = detail.data ?? row
  return (
    <div className="comparison-commit" role="group" aria-label={side + ' commit'}>
      <span className="comparison-avatar" aria-hidden="true">
        {initials(commit?.author ?? '') || '·'}
      </span>
      <span className={'comparison-' + side.toLowerCase()}>{side}</span>
      <span className="truncate" title={commit?.author}>
        {commit?.author}
      </span>
      <code className={'comparison-' + side.toLowerCase() + '-id'} title={oid}>
        {oid.slice(0, 12)}
      </code>
      {commit && (
        <>
          <time dateTime={commit.authoredAt} title={commit.authoredAt}>
            {commit.authoredAt.slice(0, 16).replace('T', ' ')}
          </time>
          <strong className="comparison-subject truncate" title={commit.subject}>
            {commit.subject}
          </strong>
        </>
      )}
    </div>
  )
}
