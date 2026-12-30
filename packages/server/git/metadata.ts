import { unavailable } from './errors.ts'
import type { Git } from './runner.ts'
import type { Repository } from '@repoperch/discovery'
const MiB = 1024 * 1024
export function iso(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) throw unavailable()
  return date.toISOString()
}

export function offset(value: string) {
  // Git can spell UTC as Z in strict ISO author and committer timestamps.
  if (value.endsWith('Z')) return 0
  const match = value.match(/([+-])(\d\d):(\d\d)$/)
  if (!match) throw unavailable()
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
}

const format = '%H%x00%an%x00%aI%x00%s'
const metadataSuffix = {
  summary: '',
  detail: '%x00%cn%x00%cI%x00%B',
  message: '%x00%B',
  author: '%x00%ae',
}
export async function metadata(
  git: Git,
  repo: Repository,
  oids: string[],
  fields: keyof typeof metadataSuffix,
  signal: AbortSignal,
) {
  return (
    await git(
      repo.root,
      [
        'log',
        '--no-walk=unsorted',
        '--stdin',
        '-z',
        '--no-show-signature',
        '--no-notes',
        '--no-decorate',
        '--no-use-mailmap',
        '--no-patch',
        '--encoding=UTF-8',
        '--format=format:' + format + metadataSuffix[fields],
        '--',
      ],
      8 * MiB,
      signal,
      { input: oids.join('\n') + '\n' },
    )
  )
    .toString()
    .split('\0')
}
