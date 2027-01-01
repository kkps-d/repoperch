import { PaneStatus, PendingState, ReadState, type Notify } from '@/components/ReadState'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Archive,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Folder,
  FolderOpen,
  GitBranch,
  Lock,
  Tag,
} from 'lucide-react'
import { checkoutSchema, type Checkout, type NavigatorData, type Status } from '@repoperch/contracts'
import { Filter } from '@/components/controls'
import { copy, useMenu } from '@/components/Menu'
import { request } from '@/data/api'
import { targetKey } from '@/data/queries'
import type { LiveCheckout } from '@/data/model'
import { hostPath } from '@/features/picker/source'

type Tree = NavigatorData['worktrees'][number]
type Related = NavigatorData['submodules'][number]
type Props = {
  target: LiveCheckout
  status?: Status
  csrf?: string
  offline: boolean
  notify: Notify
  inDrawer: boolean
  add: (item: Checkout) => Promise<void>
  reveal: (oid: string, generation?: string, stash?: boolean) => void
  compare?: (base: string, tip: string, mode: 'direct' | 'merge-base', generation?: string) => void
  comparisonRevisions: () => { head?: string; selected?: string }
  filter: string
  update: (filter: string) => void
}
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
type Ref = NavigatorData['refs'][number]

export function Navigator({
  target,
  status,
  csrf,
  offline,
  notify,
  inDrawer,
  add,
  reveal,
  compare,
  comparisonRevisions,
  filter,
  update,
}: Props) {
  const menu = useMenu()
  const [closed, setClosed] = useState(new Set(['Tags']))
  const [selected, setSelected] = useState('')
  const controller = useRef<AbortController>(undefined)
  useEffect(() => () => controller.current?.abort(), [])
  const query = useQuery({
    queryKey: [...targetKey(target), 'navigator'],
    queryFn: ({ signal }) => target.navigator(signal),
    enabled: !offline,
    refetchOnMount: 'always',
    refetchInterval: 30000,
  })
  const data = query.data?.data
  const match = (name: string) =>
    name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  const head = status?.head
  const current = head && head.kind !== 'detached' ? head.branch : undefined
  const trees = data?.worktrees ?? []
  const occupied = new Map(trees.filter((t) => t.branch && !t.current).map((t) => [t.branch, t]))
  function select(key: string, oid: string | null) {
    setSelected(key)
    if (oid) reveal(oid, query.data?.generation, key.startsWith('stash@{'))
    else notify('No commit available for this selection.')
  }
  async function open(item: Related) {
    if (!item.handle || offline) {
      notify('This checkout is unavailable. Refresh the repository and try again.')
      return
    }
    controller.current?.abort()
    const { signal } = (controller.current = new AbortController())
    try {
      const result = await request(hostPath(target.host) + '/register', checkoutSchema, {
        method: 'POST',
        csrf,
        signal,
        body: JSON.stringify({ handle: item.handle }),
      })
      if (result.data.target.host !== target.host) throw new Error('Unexpected checkout host')
      if (!signal.aborted) await add(result.data)
    } catch (error) {
      if (signal.aborted) return
      notify(error instanceof Error ? error.message : 'Could not open checkout', 'error')
      void query.refetch()
    }
  }
  function group(key: string, name: string, children: ReactNode[], icon?: ReactNode) {
    if (filter && !children.length) return null
    const expanded = !!filter || !closed.has(key)
    return (
      <div className="ref-group" key={key}>
        <button
          className={'tree-row ' + (icon ? '' : 'ref-heading')}
          aria-expanded={children.length ? expanded : undefined}
          disabled={!children.length}
          onClick={() =>
            setClosed((old) => {
              const next = new Set(old)
              if (expanded) next.add(key)
              else next.delete(key)
              return next
            })
          }
        >
          {children.length ? (
            expanded ? (
              <ChevronDown />
            ) : (
              <ChevronRight />
            )
          ) : (
            <span className="ref-space" />
          )}
          {icon}
          <span className="truncate">{name}</span>
        </button>
        {expanded && <div className="ref-children">{children}</div>}
      </div>
    )
  }
  function related(item: Related, tree?: Tree) {
    const key = item.path
    const parts = item.path.split(/[\\/]/)
    const label =
      tree && !tree.main && trees.some((t) => t !== tree && t.name === tree.name)
        ? item.name + ' (' + parts.at(-2) + ')'
        : item.name
    const title = [
      tree ? 'Worktree: ' + item.name : 'Submodule: ' + item.name,
      'Location: ' + item.path,
      tree && 'Branch: ' + (tree.branch ?? 'Detached HEAD'),
      item.oid,
      tree?.locked && 'Locked',
      !tree?.current && !item.handle && 'Unavailable',
    ]
      .filter(Boolean)
      .join('\n')
    const activate = () => (tree?.current ? select(key, item.oid) : void open(item))
    return (
      <button
        className={'tree-row ref-item ' + (selected === key ? 'chosen' : '')}
        key={key}
        title={title}
        aria-current={tree?.current || undefined}
        onClick={() => (tree ? select(key, item.oid) : activate())}
        onDoubleClick={tree ? activate : undefined}
        onKeyDown={(event) => {
          if (tree && event.key === 'Enter') {
            event.preventDefault()
            activate()
          }
        }}
        onContextMenu={(event) =>
          menu(event, [
            !!item.handle && ["Open '" + label + "'", activate],
            !!tree && !!item.oid && ['Reveal in All Commits', () => select(key, item.oid)],
            null,
            ['Copy Path', () => copy(item.path)],
          ])
        }
      >
        {tree ? <Folder /> : <Box />}
        <span className="truncate">{label}</span>
        {tree?.locked && <Lock />}
        {!tree?.current && !item.handle && <small>Unavailable</small>}
      </button>
    )
  }
  function row(ref: Ref, name: string, kind: 'branch' | 'tag' | 'stash') {
    const short = ref.name.replace(/^refs\/(heads|tags|remotes)\//, '')
    const tree = ref.name.startsWith('refs/heads/') ? occupied.get(short) : undefined
    const active = ref.name === 'refs/heads/' + current
    const tracking = active && status?.upstream
    const jump = () => select(ref.name, ref.oid)
    return (
      <button
        key={ref.name}
        className={'tree-row ref-item ' + (selected === ref.name ? 'chosen' : '')}
        title={[short, ref.oid, tree?.path, tracking && tracking.ref].filter(Boolean).join('\n')}
        aria-current={active || undefined}
        onClick={jump}
        onContextMenu={(event) => {
          const revisions = comparisonRevisions()
          const base =
            trees.find((tree) => tree.current)?.oid ??
            (head && head.kind !== 'unborn' ? head.oid : revisions.head)
          const selected = revisions.selected
          const tip = ref.oid
          const compareBranch = kind === 'branch' && compare
          const generation = query.data?.generation
          menu(event, [
            !!ref.oid && [kind === 'stash' ? 'Show stash changes' : 'Reveal in All Commits', jump],
            !!tree?.handle && ['Open Worktree', () => void open(tree)],
            !!compareBranch && !!base && !!tip && base !== tip && [
              'Compare with HEAD',
              () => compareBranch(base, tip, 'direct', generation),
            ],
            !!compareBranch && !!selected && !!tip && selected !== tip && [
              'Compare with Selected Commit',
              () => compareBranch(selected, tip, 'direct', generation),
            ],
            !!compareBranch && !!base && !!tip && base !== tip && [
              'Review from Merge Base with HEAD',
              () => compareBranch(base, tip, 'merge-base', generation),
            ],
            null,
            [kind === 'branch' ? 'Copy Branch Name' : 'Copy Name', () => copy(short)],
            !!ref.oid && ['Copy Commit ID', () => copy(ref.oid!)],
          ])
        }}
      >
        {active ? (
          <Check />
        ) : kind === 'tag' ? (
          <Tag />
        ) : kind === 'stash' ? (
          <Archive />
        ) : (
          <GitBranch />
        )}
        <span className="truncate">{name}</span>
        {tree && <Folder />}
        {tracking && (
          <small>
            {tracking.state !== 'available'
              ? tracking.state
              : [
                  tracking.ahead ? tracking.ahead + '↑' : '',
                  tracking.behind ? tracking.behind + '↓' : '',
                ]
                  .join(' ')
                  .trim()}
          </small>
        )}
      </button>
    )
  }
  function refs(
    prefix: string,
    kind: 'tag' | 'branch' = 'branch',
    candidates = data?.refs ?? [],
  ): ReactNode[] {
    const folders = new Map<string, Ref[]>()
    const leaves: Ref[] = []
    for (const ref of candidates) {
      if (!ref.name.startsWith(prefix) || !match(ref.name.replace(/^refs\/[^/]+\//, ''))) continue
      const suffix = ref.name.slice(prefix.length)
      const split = suffix.indexOf('/')
      if (split < 0) leaves.push(ref)
      else {
        const name = suffix.slice(0, split)
        if (!folders.has(name)) folders.set(name, [])
        folders.get(name)!.push(ref)
      }
    }
    return [
      ...[...folders.keys()].sort(order.compare).map((name) => {
        const key = prefix + name + '/'
        return group(
          key,
          name,
          refs(key, kind, folders.get(name)),
          closed.has(key) ? <Folder /> : <FolderOpen />,
        )
      }),
      ...leaves
        .sort((a, b) => order.compare(a.name, b.name))
        .map((ref) => row(ref, ref.name.slice(prefix.length), kind)),
    ]
  }
  const remotes = new Set(data?.remotes)
  for (const ref of data?.refs ?? []) {
    if (ref.name.startsWith('refs/remotes/')) remotes.add(ref.name.split('/')[2])
  }
  const worktrees = trees.filter((t) => match(t.path + ' ' + (t.branch ?? '')))
  const main = trees.find((t) => t.main)
  const children = worktrees.filter((t) => !t.main).map((item) => related(item, item))
  return (
    <div className="live-navigator">
      <Filter placeholder="Filter refs" value={filter} update={update} />
      <div className="scroll tree">
        {(!data || inDrawer) && (query.isError || query.isLoading) && (
          <ReadState result={query} label="references" />
        )}
        {data && (
          <>
            {trees.length > 1 &&
              worktrees.length > 0 &&
              group(
                'Worktrees',
                'Worktrees',
                main && !main.current
                  ? [
                      ...(worktrees.includes(main) ? [related(main, main)] : []),
                      <div key="linked" className="ref-linked">
                        {children}
                      </div>,
                    ]
                  : children,
              )}
            {group('Branches', 'Branches', refs('refs/heads/'))}
            {group(
              'Remotes',
              'Remotes',
              [...remotes]
                .sort(order.compare)
                .map((name) => {
                  const key = 'refs/remotes/' + name + '/'
                  return group(key, name, refs(key), <Cloud />)
                })
                .filter(Boolean),
            )}
            {group('Tags', 'Tags', refs('refs/tags/', 'tag'))}
            {group(
              'Stashes',
              'Stashes',
              (data?.stashes ?? [])
                .filter((s) => match(s.name))
                .map((s) => row(s, s.name, 'stash')),
            )}
            {group(
              'Submodules',
              'Submodules',
              (data?.submodules ?? []).filter((s) => match(s.name)).map((s) => related(s)),
            )}
          </>
        )}
      </div>
      <PaneStatus>
        {data && !inDrawer && query.isError && <ReadState result={query} label="references" />}
        {query.isFetching && data && !query.isError && (
          <PendingState inline>Updating references…</PendingState>
        )}
      </PaneStatus>
    </div>
  )
}
