import { Badge } from './ui/badge'

const badges: Record<string, [string, string]> = {
  '?': ['+', 'Untracked'],
  A: ['+', 'Added'],
  D: ['−', 'Deleted'],
  M: ['M', 'Modified'],
  T: ['T', 'Type changed'],
  '!': ['!', 'Conflict'],
  R: ['R', 'Renamed'],
  C: ['C', 'Copied'],
}

export function FileStatus({ status }: { status: string }) {
  const [symbol, label] = badges[status] ?? [status, status]
  return (
    <Badge className={'status status-' + label} role="img" aria-label={label} title={label}>
      {symbol}
    </Badge>
  )
}
