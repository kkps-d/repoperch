import { useEffect, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { statisticsQuerySchema, type Statistics, type StatisticsQuery } from '@forkette/contracts'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { targetKey } from './data/queries'
import type { LiveCheckout } from './data/model'
import { ReadState } from './ReadState'
import './repository-statistics.css'

const colors = [1, 2, 3, 4, 5, 6].map((n) => `var(--chart-${n})`)
const formatCount = new Intl.NumberFormat()
const formatPercent = new Intl.NumberFormat(undefined, {
  style: 'percent',
  maximumFractionDigits: 1,
})
const formatMonth = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const allDates: StatisticsQuery = {}
const pageSize = 12

type Series = { name: string; count: number }
type Bucket = { label: string; title?: string; counts: number[] }

function commitCount(count: number) {
  return `${formatCount.format(count)} ${count === 1 ? 'commit' : 'commits'}`
}

function name(person: Statistics['contributors'][number]) {
  return person.name || person.email || 'Unknown author'
}

function Histogram({
  buckets,
  series,
  unit,
}: {
  buckets: Bucket[]
  series: string[]
  unit: 'months' | 'weekdays' | 'hours'
}) {
  const totals = buckets.map(({ counts }) => counts.reduce((sum, count) => sum + count, 0))
  const step = Math.max(1, Math.ceil(Math.max(...totals) / 3))
  return (
    <div className="statistics-histogram">
      <div className="statistics-axis" aria-hidden="true">
        {[3, 2, 1, 0].map((tick) => (
          <span key={tick}>{formatCount.format(tick * step)}</span>
        ))}
      </div>
      <div className="statistics-plot-scroll">
        <div className={`statistics-plot ${unit}`}>
          {buckets.map(({ label, title, counts }, i) => {
            const details = counts
              .map((count, index) =>
                count ? `${series[index]}: ${formatCount.format(count)}` : '',
              )
              .filter(Boolean)
            const summary = `${title ?? label}: ${commitCount(totals[i])}`
            const description =
              details.length && series.length > 1 ? [summary, ...details].join('\n') : summary
            return (
              <div
                className="statistics-column"
                key={title ?? label}
                role="img"
                aria-label={description}
                title={description}
              >
                <div className="statistics-bar" aria-hidden="true">
                  {counts.map((count, index) => (
                    <span
                      key={index}
                      style={{
                        height: `${(count / (step * 3)) * 100}%`,
                        backgroundColor: colors[index],
                      }}
                    />
                  ))}
                </div>
                <span className="statistics-tick" aria-hidden="true">
                  {label}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Swatch({ index }: { index: number }) {
  return (
    <span aria-hidden="true" className="statistics-swatch" style={{ background: colors[index] }} />
  )
}

function Contributors({ contributors }: Pick<Statistics, 'contributors'>) {
  const [page, setPage] = useState(0)
  const visiblePage = Math.min(page, Math.ceil(contributors.length / pageSize) - 1)
  const offset = visiblePage * pageSize
  return (
    <>
      <table className="statistics-contributors">
        <thead>
          <tr>
            <th scope="col">Contributor</th>
            <th scope="col">Commits</th>
          </tr>
        </thead>
        <tbody>
          {contributors.slice(offset, offset + pageSize).map((person) => (
            <tr key={JSON.stringify([person.name, person.email])}>
              <th scope="row">
                <span title={name(person)}>{name(person)}</span>
                {person.email && person.name && <span title={person.email}>{person.email}</span>}
              </th>
              <td>{formatCount.format(person.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {contributors.length > pageSize && (
        <div className="statistics-pagination">
          <span aria-live="polite">
            {formatCount.format(offset + 1)}–
            {formatCount.format(Math.min(offset + pageSize, contributors.length))} of{' '}
            {formatCount.format(contributors.length)}
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Previous contributors"
            disabled={!offset}
            onClick={() => setPage(visiblePage - 1)}
          >
            <ChevronLeft size={16} aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Next contributors"
            disabled={offset + pageSize >= contributors.length}
            onClick={() => setPage(visiblePage + 1)}
          >
            <ChevronRight size={16} aria-hidden />
          </Button>
        </div>
      )}
    </>
  )
}

function TopContributors({ series, total }: { series: Series[]; total: number }) {
  let offset = 0
  const sectors = series.map(({ count }, index) => {
    const start = offset
    offset += count
    return `${colors[index]} ${(start / total) * 100}% ${(offset / total) * 100}%`
  })
  return (
    <div className="statistics-share">
      <div
        className="statistics-donut"
        style={{ '--sectors': sectors.join(', ') } as CSSProperties}
        aria-hidden="true"
      >
        <div>
          <strong>{formatCount.format(total)}</strong>
          <span>{total === 1 ? 'Commit' : 'Commits'}</span>
        </div>
      </div>
      <ul className="statistics-shares">
        {series.map(({ name, count }, index) => (
          <li key={index}>
            <Swatch index={index} />
            <span title={name}>{name}</span>
            <strong>{formatPercent.format(count / total)}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Charts({ data, filterKey }: { data: Statistics; filterKey: string }) {
  const top = data.contributors.slice(0, 5)
  const series = top.map((person) => ({
    name: top.some((other) => other !== person && name(other) === name(person))
      ? `${name(person)} (${person.email})`
      : name(person),
    count: person.count,
  }))
  const other = data.total - series.reduce((sum, { count }) => sum + count, 0)
  if (other) series.push({ name: 'Other contributors', count: other })
  const months = data.months.map(({ month, total, topCounts }) => {
    const otherCount = total - topCounts.reduce((sum, count) => sum + count, 0)
    return {
      label: formatMonth.format(new Date(`${month}-01T00:00:00Z`)),
      title: month,
      counts: other ? [...topCounts, otherCount] : topCounts,
    }
  })
  return (
    <div className="statistics-cards">
      <section className="statistics-card" aria-labelledby="statistics-months">
        <div className="statistics-card-heading">
          <div>
            <h3 id="statistics-months">Commits per month</h3>
            <p>Months with commits</p>
          </div>
          <span className="statistics-total" aria-live="polite">
            {commitCount(data.total)}
          </span>
        </div>
        <Histogram unit="months" buckets={months} series={series.map(({ name }) => name)} />
        <ul className="statistics-legend" aria-label="Contributors by color">
          {series.map(({ name }, index) => (
            <li key={index}>
              <Swatch index={index} />
              <span title={name}>{name}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="statistics-contributor-cards">
        <section className="statistics-card" aria-labelledby="statistics-contributors">
          <h3 id="statistics-contributors">All contributors</h3>
          <Contributors key={filterKey} contributors={data.contributors} />
        </section>
        <section className="statistics-card" aria-labelledby="statistics-top">
          <h3 id="statistics-top">Top contributors</h3>
          <TopContributors series={series} total={data.total} />
        </section>
      </div>
      <section className="statistics-card" aria-labelledby="statistics-weekdays">
        <h3 id="statistics-weekdays">Commits per weekday</h3>
        <Histogram
          unit="weekdays"
          buckets={[1, 2, 3, 4, 5, 6, 0].map((day) => ({
            label: days[day].slice(0, 3),
            title: days[day],
            counts: [data.weekdays[day]],
          }))}
          series={['Commits']}
        />
      </section>
      <section className="statistics-card" aria-labelledby="statistics-hours">
        <h3 id="statistics-hours">Commits per day hour</h3>
        <Histogram
          unit="hours"
          buckets={data.hours.map((count, hour) => ({
            label: String(hour),
            title: `${String(hour).padStart(2, '0')}:00 UTC`,
            counts: [count],
          }))}
          series={['Commits']}
        />
      </section>
    </div>
  )
}

export function RepositoryStatistics({ target }: { target: LiveCheckout }) {
  const [filter, setFilter] = useState(allDates)
  const [draft, setDraft] = useState<StatisticsQuery>()
  const [busy, setBusy] = useState(false)
  const result = useQuery({
    queryKey: [...targetKey(target), 'statistics', filter],
    queryFn: ({ signal }) => target.statistics(filter, signal),
    staleTime: 0,
  })
  const dates = draft ?? result.data?.bounds ?? allDates
  const reversed = !!dates.start && !!dates.end && dates.start > dates.end
  const range = statisticsQuerySchema.safeParse({
    start: dates.start || undefined,
    end: dates.end || undefined,
  })
  useEffect(() => {
    if (!result.isFetching) return
    const timer = setTimeout(() => setBusy(true), 150)
    return () => {
      clearTimeout(timer)
      setBusy(false)
    }
  }, [result.isFetching])

  return (
    <div className="statistics-body">
      <p className="statistics-path" title={target.path}>
        {target.path}
      </p>
      <div className="statistics-filters">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (range.success) setFilter(range.data)
          }}
        >
          <label>
            Start date
            <Input
              type="date"
              value={dates.start ?? ''}
              onChange={(event) => setDraft({ ...dates, start: event.target.value })}
              aria-invalid={!range.success || undefined}
            />
          </label>
          <label>
            End date
            <Input
              type="date"
              value={dates.end ?? ''}
              onChange={(event) => setDraft({ ...dates, end: event.target.value })}
              aria-invalid={!range.success || undefined}
            />
          </label>
          <div className="statistics-actions">
            <Button size="default" variant="default" type="submit" disabled={!range.success}>
              Apply date range
            </Button>
            <Button
              size="default"
              variant="outline"
              type="button"
              onClick={() => {
                setFilter(allDates)
                setDraft(undefined)
              }}
              disabled={!draft && !filter.start && !filter.end}
            >
              All dates
            </Button>
          </div>
        </form>
        {!range.success && (
          <p className="statistics-error" role="alert">
            {reversed
              ? 'Start date must be on or before end date.'
              : 'Enter a valid date with a four-digit year.'}
          </p>
        )}
        <p className="statistics-scope">All Commits · Author dates in UTC</p>
      </div>
      {result.data?.shallow && (
        <p className="statistics-notice" role="status">
          Only commits available in this shallow checkout are counted.
        </p>
      )}
      {(result.isError || (!result.data && busy)) && (
        <ReadState result={result} label="repository statistics" />
      )}
      {result.data && (
        <>
          {busy && (
            <p className="statistics-scope" role="status">
              Updating statistics…
            </p>
          )}
          {result.data.total ? (
            <Charts data={result.data} filterKey={JSON.stringify(filter)} />
          ) : (
            <p className="statistics-empty" role="status">
              {result.data.bounds
                ? 'No commits in this date range.'
                : 'No commits in this repository.'}
            </p>
          )}
        </>
      )}
    </div>
  )
}
