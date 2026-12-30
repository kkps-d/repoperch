import type { MouseEventHandler, ReactNode } from 'react'
import { AuthorAvatar } from '@/components/AuthorAvatar'
import { highlight, type SearchHighlights } from '@/features/search/Search'
import { localCommitTime } from '@/lib/utils'

export const rowHeight = 32

type Props = {
  id: string | number
  oid: string
  shortId: string
  subject: string
  author: string
  avatarHash?: string
  timestamp: string
  dateTitle?: string
  selected: boolean
  count: number
  offset: number
  search?: SearchHighlights
  lanes: ReactNode
  refs: ReactNode
  marker: ReactNode
  onClick: MouseEventHandler<HTMLDivElement>
  onContextMenu: MouseEventHandler<HTMLDivElement>
}

export function CommitRow({
  id,
  oid,
  shortId,
  subject,
  author,
  avatarHash,
  timestamp,
  dateTitle = timestamp,
  selected,
  count,
  offset,
  search,
  lanes,
  refs,
  marker,
  onClick,
  onContextMenu,
}: Props) {
  const match = search?.matches.has(oid)
  const messageQuery = match && search?.mode === 'message' ? search.query : undefined
  const authorQuery = match && search?.mode === 'author' ? search.query : undefined
  return (
    <div
      id={'commit-' + id}
      role="option"
      className="columns commit-row"
      data-search-match={match || undefined}
      aria-selected={selected}
      aria-setsize={count}
      aria-posinset={offset + 1}
      title={subject + ' · ' + author + ' · ' + oid}
      onClick={onClick}
      onContextMenu={onContextMenu}
    >
      {lanes}
      <div className="subject">
        {refs}
        <span className="truncate">{highlight(subject, messageQuery)}</span>
        {marker}
      </div>
      <span className="author">
        <span className="author-name">
          <AuthorAvatar name={author} hash={avatarHash} />
          <span className="truncate">{highlight(author, authorQuery)}</span>
        </span>
      </span>
      <code>{highlight(shortId, messageQuery)}</code>
      <span className="date" title={dateTitle}>
        {localCommitTime(timestamp)}
      </span>
    </div>
  )
}
