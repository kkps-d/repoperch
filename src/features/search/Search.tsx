import { EmptyState, PendingState, ReadError } from '@/components/ReadState'
import { skipToken, useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SearchQuery } from '@repoperch/contracts'
import { ChevronDown, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Action } from '@/components/controls'
import { copy, useMenu } from '@/components/Menu'
import { ApiError } from '@/data/api'
import { identity, type LiveCheckout } from '@/data/model'
import { commitSearchQuery, historyQuery } from '@/data/queries'

type Criteria = Pick<SearchQuery, 'query' | 'mode' | 'scope'>
export type SearchHighlights = Pick<Criteria, 'query' | 'mode'> & { matches: Set<string> }
const labels = { message: 'Commit Message', author: 'Author', path: 'Path', diff: 'Diff Content' }
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export function highlight(text: string, query?: string) {
  if (!query) return text
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp('(' + literal + ')', 'iu'))
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

type Session = {
  open: boolean
  draft: Criteria
  submitted?: Criteria
  recent: Criteria[]
  autoReveal: boolean
  scroll: number
}
const initial: Session = {
  open: false,
  draft: { query: '', mode: 'message', scope: 'repository' },
  recent: [],
  autoReveal: false,
  scroll: 0,
}

export function useCommitSearch(
  target: LiveCheckout | undefined,
  checkouts: string[],
  offline: boolean,
  reveal: (oid: string, generation: string, automatic: boolean) => void,
) {
  const client = useQueryClient()
  const [sessions, setSessions] = useState<Record<string, Session>>({})
  const id = target ? identity(target) : ''
  const session = sessions[id] ?? initial
  const { open, draft, submitted, recent, autoReveal } = session
  useEffect(() => {
    setSessions((old) => {
      if (Object.keys(old).every((key) => checkouts.includes(key))) return old
      return Object.fromEntries(Object.entries(old).filter(([key]) => checkouts.includes(key)))
    })
  }, [checkouts])
  function update(patch: Partial<Session>) {
    setSessions((old) => ({ ...old, [id]: { ...(old[id] ?? initial), ...patch } }))
  }
  function change(patch: Partial<Criteria>) {
    update({ draft: { ...draft, ...patch }, submitted: undefined, autoReveal: false, scroll: 0 })
  }
  const active = target && open ? submitted : undefined
  const history = useInfiniteQuery({
    ...(target
      ? historyQuery(target)
      : {
          queryKey: ['inactive-history'],
          queryFn: skipToken,
          initialPageParam: null,
          getNextPageParam: () => undefined,
        }),
    enabled: !!active && !offline,
  })
  const generation = history.data?.pages[0].generation
  const result = useInfiniteQuery({
    ...(target && active && generation
      ? commitSearchQuery(target, generation, active)
      : {
          queryKey: ['inactive-search'],
          queryFn: skipToken,
          initialPageParam: undefined,
          getNextPageParam: () => undefined,
        }),
    enabled: !!generation && !!active && !offline,
  })
  useEffect(() => {
    if (offline && target)
      void client.cancelQueries({ queryKey: ['checkout', id, target.generation, 'search'] })
  }, [offline, id, target?.generation])
  const items = useMemo(() => result.data?.pages.flatMap((page) => page.items) ?? [], [result.data])
  const last = result.data?.pages.at(-1)
  const highlights = useMemo(
    () =>
      active && {
        query: active.query,
        mode: active.mode,
        matches: new Set(items.map((item) => item.oid)),
      },
    [active, items],
  )
  function submit(criteria: Criteria) {
    if (!criteria.query || offline) return
    const previous = recent.filter(
      (item) =>
        item.query !== criteria.query ||
        item.mode !== criteria.mode ||
        item.scope !== criteria.scope,
    )
    update({
      draft: criteria,
      submitted: criteria,
      recent: [criteria, ...previous].slice(0, 10),
      autoReveal: true,
      scroll: 0,
    })
    if (target && generation && criteria === submitted) {
      void client.resetQueries({
        queryKey: commitSearchQuery(target, generation, criteria).queryKey,
      })
    }
  }
  function retry() {
    if (!target || !active) return
    if (!generation) void history.refetch()
    else if (result.error instanceof ApiError && result.error.code === 'CURSOR_EXPIRED') {
      void client.resetQueries({ queryKey: commitSearchQuery(target, generation, active).queryKey })
      void client.resetQueries({ queryKey: historyQuery(target).queryKey, exact: true })
    } else if (result.isFetchNextPageError) void result.fetchNextPage()
    else void result.refetch()
  }
  useEffect(() => {
    if (!active || !generation || offline || result.isFetching || result.isError) return
    if (!items.length && result.hasNextPage) {
      void result.fetchNextPage()
    } else if (autoReveal && result.isSuccess) {
      update({ autoReveal: false })
      if (items[0]) reveal(items[0].oid, generation, true)
    }
  }, [
    active,
    generation,
    offline,
    result.isFetching,
    result.isError,
    result.hasNextPage,
    items,
    autoReveal,
  ])
  return {
    session,
    update,
    change,
    submit,
    retry,
    highlights,
    history,
    generation,
    items,
    last,
    result,
    offline,
    reveal,
  }
}

type SearchProps = { search: ReturnType<typeof useCommitSearch>; selected?: string }

export function CommitSearch({ search, selected }: SearchProps) {
  const {
    session,
    update,
    change,
    submit,
    retry,
    highlights,
    history,
    generation,
    items,
    last,
    result,
    offline,
    reveal,
  } = search
  const { draft, recent, submitted } = session
  const menu = useMenu()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [suggestions, setSuggestions] = useState(false)
  const error = generation ? result.error : history.error
  const busy = !!submitted && (result.isFetching || (!generation && history.isFetching))
  const incomplete = result.data?.pages.some((page) => page.incomplete)
  const query = highlights?.query
  useLayoutEffect(() => {
    input.current?.focus()
  }, [])
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = session.scroll
  }, [submitted, items])
  return (
    <section
      className="commit-search live-navigator"
      aria-label="Search Commits"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !suggestions && !event.defaultPrevented) {
          event.preventDefault()
          update({ open: false })
        }
      }}
    >
      <div>
        <h2 className="px-3 pt-2 text-sm font-semibold">Search Commits</h2>
        <div className="filter">
          <DropdownMenu open={suggestions} onOpenChange={setSuggestions}>
            <DropdownMenuTrigger asChild>
              <Button aria-label="Recent Queries" size="icon-sm">
                <Search size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                input.current?.focus()
              }}
            >
              <div className="search-heading">Recent Queries</div>
              {recent.map((item, i) => (
                <DropdownMenuItem key={i} onSelect={() => submit(item)} disabled={offline}>
                  <span className="truncate">
                    {labels[item.mode]} “{item.query}”
                  </span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!recent.length} onSelect={() => update({ recent: [] })}>
                Clear Recents
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Input
            ref={input}
            aria-label="Search commits"
            placeholder={labels[draft.mode].replace('Message', 'message')}
            value={draft.query}
            maxLength={256}
            autoComplete="off"
            onChange={(event) => change({ query: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) submit(draft)
            }}
          />
          {draft.query && (
            <Action
              icon="close"
              label="Clear search"
              click={() => {
                change({ query: '' })
                input.current?.focus()
              }}
            />
          )}
        </div>
        <div className="search-options">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label="Search by">
                {labels[draft.mode]} <ChevronDown size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={draft.mode}>
                {(Object.keys(labels) as Criteria['mode'][]).map((mode) => (
                  <DropdownMenuRadioItem key={mode} value={mode} onSelect={() => change({ mode })}>
                    {labels[mode]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <div className="search-heading">Search</div>
              <DropdownMenuRadioGroup value={draft.scope}>
                <DropdownMenuRadioItem
                  value="repository"
                  onSelect={() => change({ scope: 'repository' })}
                >
                  Repository
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="branch" onSelect={() => change({ scope: 'branch' })}>
                  Current Branch
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span role="status">
            {items.length > 0 &&
              items.length.toLocaleString() + (last?.nextCursor ? '+' : '') + ' results'}
          </span>
        </div>
      </div>
      <div
        className="scroll"
        ref={list}
        onScroll={(event) => {
          session.scroll = event.currentTarget.scrollTop
        }}
      >
        {items.map((item) => {
          const jump = () => reveal(item.oid, generation!, false)
          return (
            <button
              className="search-result"
              key={item.oid}
              aria-current={item.oid === selected || undefined}
              title={[item.subject, item.author, item.oid, ...item.paths].join('\n')}
              onClick={jump}
              onContextMenu={(event) =>
                menu(event, [
                  ['Reveal in RepoPerch', jump],
                  null,
                  ['Copy Commit SHA', () => copy(item.oid)],
                  ['Copy Subject', () => copy(item.subject)],
                ])
              }
            >
              <span className="search-initial" aria-label={item.author}>
                {Array.from(item.author)[0]?.toUpperCase()}
              </span>
              <span className="truncate">
                {highlight(item.subject, draft.mode === 'message' ? query : undefined)}
              </span>
              <time>{date.format(new Date(item.authoredAt))}</time>
              {item.paths.map((path) => (
                <span key={path} className="search-path truncate">
                  {highlight(path, draft.mode === 'path' ? query : undefined)}
                </span>
              ))}
            </button>
          )
        })}
        {incomplete && (
          <p className="empty" role="status">
            Search skipped commits with missing parents.
          </p>
        )}
        {offline && (
          <p className="empty" role="status">
            Host offline
          </p>
        )}
        {!offline && submitted && error && (
          <ReadError
            detail={error instanceof ApiError ? error.message : undefined}
            actions={
              <Button variant="secondary" onClick={retry} disabled={busy}>
                Retry
              </Button>
            }
          >
            Could not load search results.
          </ReadError>
        )}
        {!offline && submitted && !error && busy && (
          <PendingState rows={!items.length}>
            {last
              ? 'Searched ' + last.scanned.toLocaleString() + ' of ' + last.total.toLocaleString()
              : 'Searching…'}
            <Button onClick={() => change({})}>Cancel</Button>
          </PendingState>
        )}
        {!offline &&
          submitted &&
          !busy &&
          !error &&
          (result.hasNextPage ? (
            <Button onClick={() => void result.fetchNextPage()}>Show more</Button>
          ) : (
            !items.length && !incomplete && <EmptyState icon={Search}>No matches</EmptyState>
          ))}
      </div>
    </section>
  )
}
