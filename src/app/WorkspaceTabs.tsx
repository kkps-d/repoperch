import { useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FolderGit2, PanelsTopLeft } from 'lucide-react'
import { Action, Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useMenu, copy } from '@/components/Menu'
import type { AnyCheckout, LiveCheckout } from '@/data/model'
import { snapshotQuery } from '@/data/queries'
import type { WorkspaceState } from './use-workspace'

// Background tabs need the dirty indicator, but no event stream or diff reads.
function BackgroundChanges({ target, open }: { target: LiveCheckout; open: () => void }) {
  const { data: count } = useQuery({
    ...snapshotQuery(target),
    select: (snapshot) => snapshot.status.counts.distinct,
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
  })
  return count ? <button className="dirty" aria-label="Open Local Changes" onClick={open} /> : null
}
export function WorkspaceTabs({
  targets,
  checkoutKey,
  tabIds,
  hosts,
  visible,
  overview,
  target,
  hostName,
  narrow,
  hidden,
  setDrawer,
  setHidden,
  clones,
  setPanel,
  tabs,
  ids,
  active,
  close,
  closeAll,
  open,
  setTabs,
  hostOffline,
  openChanges,
  working,
  dirty,
  recentIndices,
  browseFolders,
  view,
  state,
}: WorkspaceState) {
  function tabName(item: AnyCheckout) {
    const peers = targets.filter((t) => t.host === item.host && t.name === item.name)
    if (!item.live || peers.length < 2)
      return item.tabSuffix ? item.name + ' · ' + item.tabSuffix : item.name
    if (
      !item.linked &&
      peers.every(
        (other) => other === item || (other.live && other.linked && other.repo === item.repo),
      )
    )
      return item.name
    const parts = item.path.split(/[\\/]/)
    for (let depth = 2; depth <= parts.length; depth++) {
      const suffix = parts.slice(-depth, -1).join('/')
      if (
        !peers.some(
          (t) => t !== item && t.path.split(/[\\/]/).slice(-depth, -1).join('/') === suffix,
        )
      )
        return item.name + ' (' + suffix + ')'
    }
    return item.name
  }
  const menu = useMenu()
  const tabBar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabBar.current
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    document.title = overview
      ? 'Repositories — RepoPerch'
      : visible
        ? target.name + ' · ' + hostName(target.host) + ' — RepoPerch'
        : 'RepoPerch'
  }, [checkoutKey, tabIds, hosts, visible, overview])
  return (
    <div className="tab-strip">
      {visible && !overview && (
        <Action
          icon={narrow || hidden ? 'openLeft' : 'closeLeft'}
          label={narrow ? 'Navigator' : hidden ? 'Show navigator' : 'Hide navigator'}
          click={() => {
            if (narrow) setDrawer(true)
            else setHidden(!hidden)
          }}
        />
      )}
      <div className="tab-bar" ref={tabBar}>
        <div className={'repo-tab overview-tab ' + (overview ? 'active' : '')}>
          <button
            aria-label="Repositories"
            aria-current={overview ? 'page' : undefined}
            onClick={() => {
              clones.props.overview()
              setPanel('')
            }}
          >
            <PanelsTopLeft size={15} aria-hidden /> Repositories
          </button>
        </div>
        {tabs.map((index) => (
          <div
            key={ids[index]}
            className={'repo-tab ' + (!overview && index === active ? 'active' : '')}
            title={targets[index].path}
            onContextMenu={(event) =>
              menu(
                event,
                [
                  ['Close', () => close(index)],
                  tabs.length > 1 && ['Close All', closeAll],
                  tabs.length > 1 && [
                    'Close All But This',
                    () => {
                      open(index)
                      setTabs([index])
                    },
                  ],
                  null,
                  ['Copy Repository Path', () => copy(targets[index].path)],
                ],
                event.currentTarget.querySelector('button')!,
              )
            }
            onAuxClick={(event) => {
              if (event.button === 1) close(index)
            }}
          >
            <button onClick={() => open(index)}>
              <FolderGit2 size={15} aria-hidden />
              {hostName(targets[index].host)}
              <span>/</span>
              {tabName(targets[index])}
            </button>
            {hostOffline(targets[index].host) ? (
              <span className="dot offline" aria-label="Offline" title="Offline" />
            ) : index !== active && targets[index].live && !targets[index].bare ? (
              <BackgroundChanges target={targets[index]} open={() => openChanges(index)} />
            ) : (
              (index === active && working.data
                ? dirty > 0
                : !targets[index].live && targets[index].dirty) && (
                <button
                  className="dirty"
                  aria-label="Open Local Changes"
                  onClick={() => openChanges(index)}
                />
              )
            )}
            <Action
              icon="close"
              label={'Close ' + hostName(targets[index].host) + ' / ' + tabName(targets[index])}
              click={() => close(index)}
            />
          </div>
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label="Open repository" title="Open repository">
            <Icon name="plus" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[min(340px,95vw)]">
          <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
            Recently opened
          </div>
          {recentIndices.slice(0, 10).map((index) => {
            const item = targets[index]
            return (
              <DropdownMenuItem key={ids[index]} onSelect={() => open(index)} title={item.path}>
                <FolderGit2 size={16} aria-hidden className="shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate">
                    {hostName(item.host)} / {item.name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground" dir="rtl">
                    <bdi>{item.path}</bdi>
                  </span>
                </span>
              </DropdownMenuItem>
            )
          })}
          {!recentIndices.length && (
            <DropdownMenuItem disabled>No recent repositories</DropdownMenuItem>
          )}
          {browseFolders && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={browseFolders}>
                <Icon name="folder" /> Browse folders
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {narrow && visible && !overview && !target.bare && (
        <Button
          onClick={() => view(state.view === 'All Commits' ? 'Local Changes' : 'All Commits')}
        >
          {state.view === 'All Commits' ? 'Local Changes' : 'All Commits'}
        </Button>
      )}
    </div>
  )
}
