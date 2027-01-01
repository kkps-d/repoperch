import { useEffect, useRef, useState } from 'react'
import { Action, Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { Brand } from '@/components/Brand'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ReadState, EmptyInventory } from '@/components/ReadState'
import { HostsDialog } from '@/features/session/Hosts'
import { useInventory, type AppProps } from './use-inventory'
import { launchShortcut } from './use-keyboard-shortcuts'
import { Workspace } from './Workspace'
import '@/styles/features.css'
import '@/styles/global.css'

export function App({ provider, account, ...navigation }: AppProps) {
  const {
    namespace,
    standalone,
    canManage,
    hosts,
    result,
    manager,
    setManager,
    managerSelection,
    add,
    remove,
    openManagedCheckout,
  } = useInventory({ provider, account, ...navigation })
  const managerLabel = standalone ? 'Manage local repositories' : 'Hosts'
  const [launchOpen, setLaunchOpen] = useState(false)
  const launchOpener = useRef<HTMLButtonElement>(null)
  function showManager(page: 'manage' | 'browse') {
    setLaunchOpen(false)
    setManager(page)
  }
  const openHosts = canManage ? () => showManager('manage') : undefined
  const browseFolders = canManage ? () => showManager('browse') : undefined
  const empty = result.data?.length === 0
  useEffect(() => {
    if (!empty || !canManage) return
    document.title = 'RepoPerch'
    const keys = (event: KeyboardEvent) => {
      if (!event.defaultPrevented && !manager && launchShortcut(event)) {
        event.preventDefault()
        setLaunchOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [empty, canManage, manager])
  return (
    <>
      {(!result.data || (empty && openHosts)) && (
        <header>
          <div className="toolbar">
            <Brand />
            {empty && openHosts && (
              <div className="tools empty-tools">
                <Button ref={launchOpener} aria-label="Open" onClick={() => setLaunchOpen(true)}>
                  <Icon name="open" /> Open
                </Button>
                <Action
                  icon={standalone ? 'folder' : 'host'}
                  label={managerLabel}
                  click={openHosts}
                >
                  {standalone ? 'Local repositories' : 'Hosts'}
                </Action>
              </div>
            )}
          </div>
          {!result.data && <div className="tab-strip" aria-hidden />}
        </header>
      )}
      {(!result.data || (empty && result.isError)) && (
        <ReadState result={result} label="repositories" />
      )}
      {result.data &&
        (empty ? (
          !result.isError && (
            <>
              <EmptyInventory refresh={() => void result.refetch()} browse={browseFolders} />
              <div className="workspace-status">
                {navigation.route && canManage && (
                  <p role="status">This checkout is no longer registered.</p>
                )}
              </div>
            </>
          )
        ) : (
          <Workspace
            inventoryError={result.isError && <ReadState result={result} label="repositories" />}
            {...navigation}
            add={add}
            provider={provider}
            targets={result.data}
            {...{
              namespace,
              account,
              openHosts,
              standalone,
              browseFolders,
              managerSelection,
            }}
            hosts={hosts.data}
          />
        ))}
      {launchOpen && empty && canManage && (
        <Dialog open onOpenChange={setLaunchOpen}>
          <DialogContent
            className="popup Open"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              const button = document.querySelector<HTMLButtonElement>(
                '.quick-launch-actions button',
              )
              if (button) {
                event.preventDefault()
                button.focus()
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (!manager && document.activeElement === document.body)
                launchOpener.current?.focus()
            }}
          >
            <div className="header">
              <DialogTitle className="lan-title">Quick Launch</DialogTitle>
              <DialogClose asChild>
                <Button aria-label="Close">
                  <Icon name="close" />
                </Button>
              </DialogClose>
            </div>
            <p>No repositories available</p>
            {browseFolders && (
              <div className="quick-launch-actions">
                <Button variant="secondary" onClick={browseFolders}>
                  <Icon name="folder" /> Browse folders
                </Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
      {manager && canManage && (
        <HostsDialog
          {...(account
            ? { account, hosts, start: manager, preferredHost: navigation.route?.host }
            : { start: manager })}
          {...{ add, remove }}
          checkouts={result.data ?? []}
          close={() => setManager(undefined)}
          open={openManagedCheckout}
        />
      )}
    </>
  )
}
