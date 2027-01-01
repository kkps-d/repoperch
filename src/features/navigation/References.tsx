import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Filter, Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMenu, copy } from '@/components/Menu'
import { EmptyState, ReadState } from '@/components/ReadState'
import type { AnyCheckout, Checkout, Ref } from '@/data/model'
import { searchQuery } from '@/data/queries'
import { searchModes, type Page } from '@/lib/page'

type ReferenceActions = {
  state: Page
  update: (patch: Partial<Page>) => void
  select: (indices: number[]) => void
  reveal: (ref: Ref) => void
}

export function useReferences({
  target,
  state,
  update,
  select,
  reveal,
  active,
}: ReferenceActions & { target: AnyCheckout; active: number }) {
  const menu = useMenu()

  const pins = state.pins
  const setPins = (pins: string[]) => update({ pins })
  function refContext(event: React.MouseEvent, ref: Ref) {
    if (target.live) return
    menu(event, [
      ['Reveal tip', () => reveal(ref)],
      [
        'Scope history',
        () => {
          reveal(ref)
          update({ scope: ref.tip })
        },
      ],
      target.head >= 0 &&
        target.head !== ref.tip && [
          'Compare with HEAD',
          () => {
            update({ scope: null })
            select([target.head, ref.tip])
          },
        ],
      [
        pins.includes(ref.name) ? 'Unpin' : 'Pin',
        () =>
          setPins(
            pins.includes(ref.name)
              ? pins.filter((name) => name !== ref.name)
              : [...pins, ref.name],
          ),
      ],
      null,
      [ref.group === 'Branches' ? 'Copy Branch Name' : 'Copy Name', () => copy(ref.name)],
    ])
  }
  const [groups, setGroups] = useState([
    'Branches',
    'Remotes',
    'Tags',
    'Stashes',
    'Worktrees',
    'origin',
    'feature',
    'fix',
  ])
  function toggle(group: string) {
    setGroups(groups.includes(group) ? groups.filter((name) => name !== group) : [...groups, group])
  }
  const search = state.search.toLowerCase()
  const [limit, setLimit] = useState(100)
  useEffect(() => setLimit(100), [active, search, state.mode])
  const searchResult = useQuery(searchQuery(target, state.mode, search))
  return { refContext, groups, toggle, search, searchResult, limit, setLimit }
}

type Props = ReferenceActions & {
  target: Checkout
  targets: AnyCheckout[]
  open: (index: number) => void
  references: ReturnType<typeof useReferences>
}

export function References({
  target,
  targets,
  state,
  update,
  select,
  reveal,
  open,
  references,
}: Props) {
  const { refContext, groups, toggle, search, searchResult, limit, setLimit } = references
  const selected = state.selected[0]
  const pins = state.pins
  const menu = useMenu()
  const linked = targets
    .map((item, index) => ({ ...item, index }))
    .filter(
      (item) =>
        item.host === target.host && item.repo === target.repo && item.worktree !== target.worktree,
    )
  const visibleRefs = target.refs.filter((ref) =>
    ref.name.toLowerCase().includes(state.filter.toLowerCase()),
  )
  const matches = searchResult.data ?? []
  function refButton(ref: Ref) {
    const current = ref.name === target.branch
    return (
      <button
        key={ref.name}
        className={
          'tree-row ' +
          (state.view === 'All Commits' && selected === ref.tip && current ? 'chosen' : '')
        }
        title={ref.name + ' · ' + target.revision(ref.tip).id}
        aria-current={current ? 'true' : undefined}
        onClick={() => reveal(ref)}
        onContextMenu={(event) => refContext(event, ref)}
      >
        <Icon name={ref.group === 'Tags' ? 'tag' : ref.group === 'Stashes' ? 'stash' : 'branch'} />
        <span className="truncate">{ref.name.split('/').at(-1)}</span>
        {current && <Icon name="check" />}
      </button>
    )
  }
  function group(name: string, content: React.ReactNode) {
    const expanded = !!state.filter || groups.includes(name)
    return (
      <div key={name} className="group">
        <button
          className="tree-row group-title"
          aria-expanded={expanded}
          onClick={() => toggle(name)}
        >
          {name}
          <Icon name={expanded ? 'down' : 'right'} />
        </button>
        {expanded && <div className="children">{content}</div>}
      </div>
    )
  }
  return (
    <Tabs
      value={state.mode === 'Refs' ? 'Refs' : 'Search'}
      onValueChange={(name) => update({ mode: name === 'Refs' ? 'Refs' : 'Message' })}
    >
      <TabsList className="tabs" aria-label="Repository navigator">
        {['Refs', 'Search'].map((name) => (
          <TabsTrigger
            key={name}
            value={name}
            className={(name === 'Refs') === (state.mode === 'Refs') ? 'active' : ''}
          >
            <Icon name={name === 'Refs' ? 'branch' : 'find'} />
            <span className="sr-only">{name}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="Refs" className="nav-tab-content" tabIndex={-1}>
        <Filter
          value={state.filter}
          update={(filter) => update({ filter })}
          placeholder="Filter refs"
        />
        <div className="scroll tree">
          {linked.length > 0 &&
            !state.filter &&
            group(
              'Worktrees',
              linked.map((item) => (
                <button
                  key={item.index}
                  className="tree-row"
                  onContextMenu={(e) =>
                    menu(e, [
                      ['Open Worktree', () => open(item.index)],
                      null,
                      ['Copy Repository Path', () => copy(item.path)],
                    ])
                  }
                  onClick={() => open(item.index)}
                >
                  <Icon name="folder" />
                  {item.path.split(/[\\/]/).at(-1)}
                </button>
              )),
            )}
          {pins.length > 0 &&
            group('Pinned', visibleRefs.filter((ref) => pins.includes(ref.name)).map(refButton))}
          {['Branches', 'Remotes', 'Tags', 'Stashes', 'Submodules'].map((name) => {
            const list = visibleRefs.filter((ref) => ref.group === name)
            if (state.filter && !list.length) return null
            const folders = new Set(
              list.filter((ref) => ref.name.includes('/')).map((ref) => ref.name.split('/')[0]),
            )
            return group(
              name,
              <>
                {[...folders]
                  .sort()
                  .map((folder) =>
                    group(
                      folder,
                      list.filter((ref) => ref.name.startsWith(folder + '/')).map(refButton),
                    ),
                  )}
                {list.filter((ref) => !ref.name.includes('/')).map(refButton)}
              </>,
            )
          })}
        </div>
      </TabsContent>
      <TabsContent value="Search" className="nav-tab-content" tabIndex={-1}>
        <Filter
          value={state.search}
          update={(search) => update({ search })}
          placeholder="Search commits"
        />
        <NativeSelect
          aria-label="Search by"
          value={state.mode}
          onChange={(event) => update({ mode: searchModes[event.target.selectedIndex] })}
        >
          {searchModes.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </NativeSelect>
        <div className="scroll">
          {search && matches.length > 0 && (
            <p className="result-count">{matches.length.toLocaleString()} matches</p>
          )}
          {matches.slice(0, limit).map((index) => (
            <button
              className="result"
              onContextMenu={(event) =>
                menu(event, [
                  [
                    'Reveal in RepoPerch',
                    () => {
                      update({ scope: null })
                      select([index])
                    },
                  ],
                  null,
                  ['Copy Commit SHA', () => copy(target.revision(index).id)],
                  ['Copy Subject', () => copy(target.revision(index).subject)],
                ])
              }
              key={index}
              onClick={() => {
                update({ scope: null })
                select([index])
              }}
            >
              {target.revision(index).subject}
              <code>{target.revision(index).id.slice(0, 7)}</code>
            </button>
          ))}
          {limit < matches.length && (
            <Button onClick={() => setLimit(limit + 100)}>Show more</Button>
          )}
          {(searchResult.isLoading || searchResult.isError) && (
            <ReadState result={searchResult} label="search results" />
          )}
          {search && !matches.length && (searchResult.isSuccess || target.head < 0) && (
            <EmptyState icon={Search}>No matches</EmptyState>
          )}
        </div>
      </TabsContent>
    </Tabs>
  )
}
