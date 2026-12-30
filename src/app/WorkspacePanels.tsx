import { useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  FlaskConical,
  PanelsTopLeft,
  Pause,
  Play,
  RotateCcw,
  Unplug,
  UserRound,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { workingQuery } from '@/data/queries'
import { CheckoutRows, HostStatus } from '@/features/session/Hosts'
import { RepositoryStatistics } from '@/features/statistics/RepositoryStatistics'
import { QuickLaunch, type LaunchCommand } from '@/features/quick-launch/QuickLaunch'
import type { WorkspaceState } from './use-workspace'

const panelControls = 'input, button:not(.header button):not(:disabled)'

function initialPanelControl(panel: string) {
  return panel === 'Open' || panel === 'Repository Statistics' ? 'input' : panelControls
}

function dialogKey(event: ReactKeyboardEvent<HTMLElement>) {
  const choices = [...event.currentTarget.querySelectorAll<HTMLElement>(panelControls)]
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const index = choices.indexOf(document.activeElement as HTMLElement)
    const direction = event.key === 'ArrowDown' ? 1 : -1
    choices[(index + direction + choices.length) % choices.length]?.focus()
  }
}
function launchCommands({
  visible,
  clones,
  comparing,
  overview,
  refresh,
  canFind,
  find,
  view,
  target,
  reset,
}: WorkspaceState): LaunchCommand[] {
  if (!visible) return []
  const commands: LaunchCommand[] = [
    { name: 'Repositories', icon: 'folder', run: clones.props.overview },
    { name: 'Compare clones', icon: 'swap', run: clones.showCompare },
    { name: 'Manage clones', icon: 'host', run: clones.props.manage },
    {
      name: 'Refresh',
      icon: 'refresh',
      run: comparing || overview ? clones.props.refresh : refresh,
    },
  ]
  if (canFind) commands.push({ name: 'Find', icon: 'find', run: find })
  commands.push({ name: 'All Commits', icon: 'commit', run: () => view('All Commits') })
  if (!target.bare)
    commands.push({ name: 'Local Changes', icon: 'changes', run: () => view('Local Changes') })
  commands.push({ name: 'Reset layout', icon: 'split', run: reset })
  return commands
}

export function WorkspacePanels(workspace: WorkspaceState) {
  const {
    panel,
    setPanel,
    show,
    target,
    hostName,
    branch,
    head,
    checkoutKey,
    targets,
    offline,
    demo,
    open,
    narrow,
    standalone,
    overview,
    comparing,
    refresh,
    canFind,
    find,
    openHosts,
    reset,
    gravatar,
    simulate,
    observe,
    openChanges,
    setSimulate,
    setOffline,
    setPagesById,
  } = workspace
  const client = useQueryClient()

  const panelContent = useRef<HTMLDivElement>(null)
  const panelOpener = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (panel) panelContent.current?.querySelector<HTMLElement>(initialPanelControl(panel))?.focus()
  }, [panel])
  return (
    <Dialog
      open={!!panel}
      onOpenChange={(open) => {
        if (!open) setPanel('')
      }}
    >
      <DialogContent
        ref={panelContent}
        aria-describedby={undefined}
        className={panel === 'Repository Statistics' ? 'statistics-dialog' : 'popup ' + panel}
        onKeyDown={panel === 'Open' || panel === 'Repository Statistics' ? undefined : dialogKey}
        onOpenAutoFocus={(event) => {
          const opener = document.activeElement
          if (opener instanceof HTMLElement && !panelContent.current?.contains(opener)) {
            panelOpener.current = opener
          }
          const first = panelContent.current?.querySelector<HTMLElement>(initialPanelControl(panel))
          if (first) {
            event.preventDefault()
            first.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const opener = panelOpener.current
          panelOpener.current = null
          if (opener?.isConnected && document.activeElement === document.body) opener.focus()
        }}
      >
        <div className="header">
          {panel === 'Scenarios' && (
            <Button aria-label="Back to More" onClick={() => show('More')}>
              <ChevronLeft size={16} />
            </Button>
          )}
          <DialogTitle asChild>
            {panel === 'Repository Statistics' ? (
              <h2>Repository Statistics</h2>
            ) : (
              <strong>{panel === 'Open' ? 'Quick Launch' : panel}</strong>
            )}
          </DialogTitle>
          <DialogClose asChild>
            <Button title="Close" aria-label="Close">
              <Icon name="close" />
            </Button>
          </DialogClose>
        </div>
        {panel === 'Open' && (
          <QuickLaunch
            commands={launchCommands(workspace)}
            targets={targets}
            hostName={hostName}
            hostOffline={workspace.hostOffline}
            registered={!!openHosts}
            open={open}
            close={() => setPanel('')}
            browseFolders={workspace.browseFolders}
          />
        )}

        {panel === 'Repository' && (
          <>
            <ScrollArea>
              <dl className="repository-details">
                <dt>Checkout</dt>
                <dd>
                  {hostName(target.host)} / <strong>{target.name}</strong>
                </dd>
                <dt>Branch</dt>
                <dd>
                  <Icon name="branch" /> {branch}
                </dd>
                {head && head.kind !== 'unborn' && (
                  <>
                    <dt>HEAD</dt>
                    <dd>
                      <code>{head.oid}</code>
                    </dd>
                  </>
                )}
                <dt>Host path</dt>
                <dd>
                  <code>{target.path}</code>
                </dd>
              </dl>
            </ScrollArea>
            <div className="dialog-actions">
              <Button onClick={() => navigator.clipboard.writeText(target.path)}>
                <Icon name="copy" /> Copy host path
              </Button>
              {target.live && target.statisticsEnabled && (
                <Button variant="outline" onClick={() => show('Repository Statistics')}>
                  <ChartColumn size={16} /> Repository Statistics…
                </Button>
              )}
            </div>
          </>
        )}
        {panel === 'Repository Statistics' && target.live && (
          <RepositoryStatistics key={checkoutKey} target={target} />
        )}
        {panel === 'Hosts' && (
          <ScrollArea>
            <div className="lan-panel">
              {[...new Set(targets.map((t) => t.host))].map((host) => (
                <section key={host}>
                  <div className="lan-actions">
                    <Icon name="host" /> <strong>{host}</strong>
                    <HostStatus online={!offline || host !== demo?.host} />
                  </div>
                  <CheckoutRows
                    registered={targets.filter((item) => item.host === host)}
                    open={(item) => open(targets.indexOf(item))}
                  />
                </section>
              ))}
            </div>
          </ScrollArea>
        )}
        {panel === 'More' && (
          <ScrollArea>
            <div className="dialog-menu">
              {narrow && !standalone && (
                <Button onClick={() => show('Open')}>
                  <Icon name="open" /> Open
                </Button>
              )}
              {narrow && !overview && !comparing && (
                <Button
                  onClick={() => {
                    setPanel('')
                    void refresh()
                  }}
                >
                  <Icon name="refresh" /> Refresh
                </Button>
              )}
              {narrow && canFind && (
                <Button
                  onClick={() => {
                    setPanel('')
                    find()
                  }}
                >
                  <Icon name="find" /> Find
                </Button>
              )}
              {narrow && !standalone && (
                <Button
                  onClick={() => {
                    if (openHosts) {
                      setPanel('')
                      openHosts()
                    } else show('Hosts')
                  }}
                >
                  <Icon name="host" /> Hosts
                </Button>
              )}
              {target.live && (
                <Button onClick={() => show('Gravatar')}>
                  <UserRound size={16} /> Gravatar
                </Button>
              )}
              <Button onClick={reset}>
                <PanelsTopLeft size={16} /> Reset layout
              </Button>
              {demo && (
                <Button onClick={() => show('Scenarios')}>
                  <FlaskConical size={16} /> Mock scenarios <ChevronRight size={16} />
                </Button>
              )}
            </div>
          </ScrollArea>
        )}
        {panel === 'Gravatar' && (
          <ScrollArea>
            <div className="gravatar-settings">
              <Button
                role="switch"
                aria-label="Use Gravatar"
                aria-checked={gravatar.enabled}
                onClick={gravatar.toggle}
              >
                Use Gravatar <span>{gravatar.enabled ? 'On' : 'Off'}</span>
              </Button>
              <p>
                Show author pictures in All Commits and Commit details. Your browser sends a hash of
                each author’s email to Gravatar for the checkouts you review in this workspace.
              </p>
              {target.live && !target.avatarsEnabled && (
                <p>Update this host’s agent to enable Gravatar lookups.</p>
              )}
            </div>
          </ScrollArea>
        )}
        {demo && panel === 'Scenarios' && (
          <>
            <ScrollArea>
              <div className="dialog-menu">
                <Button
                  onClick={() => {
                    if (!simulate) {
                      demo.reset()
                      observe()
                      openChanges(demo.target)
                    }
                    setSimulate(!simulate)
                    setPanel('')
                  }}
                >
                  {simulate ? <Pause size={16} /> : <Play size={16} />}
                  {simulate ? 'Pause simulated updates' : 'Simulate live agent edits'}
                </Button>
                {demo.actions.map((action, index) => (
                  <Button
                    key={action.name}
                    onClick={() => {
                      setSimulate(false)
                      action.run()
                      void client.invalidateQueries({
                        queryKey: workingQuery(targets[demo.target]).queryKey,
                      })
                      openChanges(demo.target)
                    }}
                  >
                    {index === 0 ? <FilePenLine size={16} /> : <Icon name="changes" />}
                    {action.name}
                  </Button>
                ))}
                <Button
                  onClick={() => {
                    setOffline(!offline)
                    setPanel('')
                  }}
                >
                  <Unplug size={16} /> {offline ? 'Reconnect' : 'Disconnect'} {demo.host}
                </Button>
              </div>
            </ScrollArea>
            <div className="dialog-actions">
              <Button
                onClick={() => {
                  setSimulate(false)
                  demo.reset()
                  setOffline(false)
                  setPagesById({})
                  void client.invalidateQueries({
                    queryKey: workingQuery(targets[demo.target]).queryKey,
                  })
                  reset()
                }}
              >
                <RotateCcw size={16} /> Reset scenarios
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
