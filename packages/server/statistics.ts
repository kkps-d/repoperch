import type { Statistics, StatisticsQuery } from '@repoperch/contracts'
import { readRefs } from './git/refs.ts'
import { unavailable, unsupported, type Git, type Repository } from './git/index.ts'

const maxCommits = 250_000
const MiB = 1024 * 1024

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

export async function repositoryStatistics(
  git: Git,
  repo: Repository,
  query: StatisticsQuery,
  signal: AbortSignal,
) {
  const { refs, generation, shallow } = await readRefs(git, repo, signal)
  const roots = [...refs.keys()]
  const output = roots.length
    ? await git(
        repo.root,
        [
          'log',
          '--stdin',
          '--max-count=' + (maxCommits + 1),
          '-z',
          '--no-show-signature',
          '--no-notes',
          '--no-decorate',
          '--no-use-mailmap',
          '--no-patch',
          '--encoding=UTF-8',
          '--format=tformat:%at%x00%an%x00%ae',
          '--',
        ],
        32 * MiB,
        signal,
        { input: roots.join('\n') + '\n' },
      )
    : Buffer.alloc(0)

  const fields = output.toString().split('\0')
  if (fields.pop() !== '' || fields.length % 3) throw unavailable()
  if (fields.length / 3 > maxCommits) throw unsupported()

  type Contributor = Statistics['contributors'][number] & { months: Map<string, number> }
  const contributors = new Map<string, Contributor>()
  const months = new Map<string, number>()
  const weekdays = Array<number>(7).fill(0)
  const hours = Array<number>(24).fill(0)
  let bounds: Statistics['bounds'] = null
  let total = 0
  for (let i = 0; i < fields.length; i += 3) {
    const [timestamp, name, email] = fields.slice(i, i + 3)
    const date = new Date(Number(timestamp) * 1000)
    if (!/^\d+$/.test(timestamp) || !Number.isFinite(+date) || date.getUTCFullYear() > 9999)
      throw unavailable()
    const day = date.toISOString().slice(0, 10)
    if (!bounds) bounds = { start: day, end: day }
    if (day < bounds.start) bounds.start = day
    if (day > bounds.end) bounds.end = day
    if ((query.start && day < query.start) || (query.end && day > query.end)) continue

    const id = JSON.stringify([name, email])
    let contributor = contributors.get(id)
    if (!contributor) {
      contributor = { name, email, count: 0, months: new Map() }
      contributors.set(id, contributor)
    }
    const month = day.slice(0, 7)
    contributor.count++
    contributor.months.set(month, (contributor.months.get(month) ?? 0) + 1)
    months.set(month, (months.get(month) ?? 0) + 1)
    weekdays[date.getUTCDay()]++
    hours[date.getUTCHours()]++
    total++
  }
  const ranked = [...contributors.values()].sort(
    (a, b) => b.count - a.count || compareText(a.name, b.name) || compareText(a.email, b.email),
  )
  const top = ranked.slice(0, 5)
  const data: Statistics = {
    bounds,
    shallow: shallow.size > 0,
    total,
    contributors: ranked.map(({ name, email, count }) => ({ name, email, count })),
    months: [...months]
      .sort(([a], [b]) => compareText(a, b))
      .map(([month, total]) => ({
        month,
        total,
        topCounts: top.map((person) => person.months.get(month) ?? 0),
      })),
    weekdays,
    hours,
  }
  if (Buffer.byteLength(JSON.stringify(data)) > 8 * MiB) throw unsupported()
  return { data, generation }
}
