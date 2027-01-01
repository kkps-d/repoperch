import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FolderGit2, GripVertical, PanelsTopLeft } from 'lucide-react'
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
import { useTabReorder } from './use-tab-reorder'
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
  const reorder = useTabReorder(tabs, setTabs, JSON.stringify(tabIds))
  useEffect(() => {
    reorder.bar.current
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    document.title = overview
      ? 'Repositories — RepoPerch'
      : visible
        ? target.name + ' · ' + hostName(target.host) + ' — RepoPerch'
        : 'RepoPerch'
  }, [checkoutKey, hosts, visible, overview])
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
      <div className="tab-bar" ref={reorder.bar}>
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
        {tabs.map((index, position) => (
          <div
            key={ids[index]}
            data-repo-tab=""
            className={'repo-tab ' + (!overview && index === active ? 'active' : '')}
            title={targets[index].path}
            onContextMenu={(event) => {
              const tab = event.currentTarget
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
                  position > 0 && [
                    'Move left',
                    () => reorder.move(position, position - 1, tab),
                  ],
                  position < tabs.length - 1 && [
                    'Move right',
                    () => reorder.move(position, position + 1, tab),
                  ],
                  ['Copy Repository Path', () => copy(targets[index].path)],
                ],
                tab.querySelector('button')!,
              )
            }}
            onAuxClick={(event) => {
              if (event.button === 1) close(index)
            }}
          >
            <button
              className="repo-tab-label"
              data-sortable={tabs.length > 1 ? '' : undefined}
              aria-current={!overview && index === active ? 'page' : undefined}
              aria-keyshortcuts={
                tabs.length > 1 ? 'Alt+Shift+ArrowLeft Alt+Shift+ArrowRight' : undefined
              }
              onPointerDown={(event) => reorder.pointerDown(event, position)}
              onPointerMove={reorder.pointerMove}
              onPointerUp={(event) => reorder.pointerEnd(event, true)}
              onPointerCancel={reorder.pointerEnd}
              onLostPointerCapture={reorder.pointerEnd}
              onClick={(event) => {
                if (!reorder.suppressClick(event.detail)) open(index)
              }}
              onKeyDown={(event) => {
                if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                event.preventDefault()
                reorder.move(
                  position,
                  position + (event.key === 'ArrowLeft' ? -1 : 1),
                  event.currentTarget.parentElement!,
                )
              }}
            >
              {tabs.length > 1 && (
                <span data-tab-grip="" aria-hidden="true">
                  <GripVertical size={15} />
                </span>
              )}
              <FolderGit2 size={15} aria-hidden />
              {hostName(targets[index].host)}
              <span>/</span>
              {tabName(targets[index])}
            </button>
            <span className="tab-indicator">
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
            </span>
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
