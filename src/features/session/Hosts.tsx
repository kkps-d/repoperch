import { FolderGit2, Monitor } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { z } from 'zod'
import {
  pairingSchema,
  type Checkout,
  type Host,
  type Pairing,
  type Target,
} from '@repoperch/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Icon } from '@/components/controls'
import { ApiError, request } from '@/data/api'
import { identity, type AnyCheckout } from '@/data/model'
import { EmptyState, PendingState, ReadError, ReadState } from '@/components/ReadState'
import { RepositoryPicker } from '@/features/picker/RepositoryPicker'
import { hostPath } from '@/features/picker/source'
import type { Account } from './Session'

type Section = 'hosts' | 'host' | 'pair'

function useTask() {
  const pending = useRef<AbortController>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => pending.current?.abort(), [])

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setError('')
    setBusy(true)
    try {
      await action(controller.signal)
    } catch (issue) {
      if (!controller.signal.aborted)
        setError(issue instanceof ApiError ? issue.message : 'The request failed. Try again.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return { busy, error, run }
}

type RepositoryActions = {
  checkouts: AnyCheckout[]
  close: () => void
  add: (item: Checkout) => Promise<void>
  remove: (target: string | Target) => Promise<void>
  open: (item: AnyCheckout) => void
}

type HostsProps = RepositoryActions & {
  account: Account
  hosts: UseQueryResult<Host[]>
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="lan-rows">{children}</ul>
}

function launchControl() {
  return [...document.querySelectorAll<HTMLButtonElement>('header button[aria-label="Open"]')].find(
    (button) => !button.disabled && button.getClientRects().length > 0,
  )
}

type DialogProps =
  | (HostsProps & { start?: 'manage' | 'browse'; preferredHost?: string })
  | (RepositoryActions & { account?: undefined; start: 'manage' | 'browse' })

export function HostsDialog(props: DialogProps) {
  const opener = useRef(document.activeElement)
  const hosts = props.account ? props.hosts.data : undefined
  const direct = props.start === 'browse'
  const [selected, setSelected] = useState(() => {
    if (!direct || !props.account) return
    const online = hosts?.filter((item) => item.online)
    return (online?.find((item) => item.id === props.preferredHost) ?? online?.[0])?.id
  })
  const [picking, setPicking] = useState(direct && (!props.account || !!selected))
  const host = hosts?.find((item) => item.id === selected)
  const browsing = picking && (!props.account || !!host)

  function cancel() {
    if (direct) props.close()
    else setPicking(false)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close()
      }}
    >
      <DialogContent
        className={browsing ? 'repository-picker' : 'popup lan-popup'}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const control =
            opener.current instanceof HTMLElement && opener.current.getClientRects().length > 0
              ? opener.current
              : launchControl()
          control?.focus()
        }}
      >
        {browsing ? (
          <RepositoryPicker
            host={host}
            hosts={hosts}
            selectHost={setSelected}
            csrf={props.account?.csrfToken}
            checkouts={props.checkouts}
            add={props.add}
            cancel={cancel}
          />
        ) : props.account ? (
          <HostsPanel
            {...props}
            initialHost={host?.id}
            browse={(id) => {
              setSelected(id)
              setPicking(true)
            }}
          />
        ) : (
          <LocalPanel {...props} browse={() => setPicking(true)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function LocalPanel({
  browse,
  remove,
  open,
  checkouts,
}: RepositoryActions & { browse: () => void }) {
  const [forget, setForget] = useState<AnyCheckout>()
  const { busy, error, run } = useTask()
  const heading = useRef<HTMLHeadingElement>(null)
  const local = checkouts.filter((item) => item.host === 'local')

  function forgetCheckout(item: AnyCheckout) {
    void run(async (signal) => {
      const { host, repo, worktree } = item
      await forgetRegistration({ host, repo, worktree }, signal)
      if (signal.aborted) return
      await remove(item)
      if (!signal.aborted) {
        setForget(undefined)
        heading.current?.focus()
      }
    })
  }

  const target = local.find((item) => forget && identity(item) === identity(forget))
  return (
    <>
      <div className="lan-heading">
        <DialogTitle className="lan-title" ref={heading} tabIndex={-1}>
          Local repositories
        </DialogTitle>
        <DialogClose asChild>
          <Button aria-label="Close" size="icon">
            <Icon name="close" />
          </Button>
        </DialogClose>
      </div>
      <ScrollArea>
        <div className="lan-panel">
          {target && (
            <RemovalConfirmation
              busy={busy}
              text={forgetWarning(target)}
              action="Forget checkout"
              confirm={() => forgetCheckout(target)}
              cancel={() => setForget(undefined)}
            />
          )}
          {error && <ReadError>{error}</ReadError>}
          <CheckoutRows registered={local} busy={busy} open={open} onForget={setForget} />
        </div>
      </ScrollArea>
      <div className="dialog-actions">
        <Button variant="default" onClick={browse} disabled={busy}>
          <Icon name="open" /> Browse folders
        </Button>
      </div>
    </>
  )
}

function HostsPanel({
  account,
  hosts,
  checkouts,
  remove,
  open,
  initialHost,
  browse,
}: HostsProps & { initialHost?: string; browse: (id: string) => void }) {
  const [section, setSection] = useState<Section>(initialHost ? 'host' : 'hosts')
  const [selected, setSelected] = useState(initialHost ?? '')
  const { busy, error, run } = useTask()
  const [pairing, setPairing] = useState<Pairing>()
  const [expiry, setExpiry] = useState(false)
  const host = hosts.data?.find((item) => item.id === selected)
  const page = host || section === 'pair' ? section : 'hosts'
  const registered = checkouts.filter((item) => item.host === selected)
  useEffect(() => {
    if (!pairing) return
    const timer = window.setTimeout(
      () => setExpiry(true),
      Date.parse(pairing.expiresAt) - Date.now(),
    )
    return () => window.clearTimeout(timer)
  }, [pairing])

  function pair() {
    setSection('pair')
    setPairing(undefined)
    setExpiry(false)
    void run(async (signal) => {
      const { data } = await request('/pairings', pairingSchema, {
        method: 'POST',
        body: '{}',
        csrf: account.csrfToken,
        signal,
      })
      if (!signal.aborted) setPairing(data)
    })
  }

  return (
    <>
      <div className="lan-heading">
        {page !== 'hosts' && (
          <Button size="icon" aria-label="Back to Hosts" onClick={() => setSection('hosts')}>
            <Icon name="left" />
          </Button>
        )}
        <DialogTitle className="lan-title">
          {page === 'pair' ? 'Add host' : page === 'host' ? host?.name : 'Hosts'}
        </DialogTitle>
        <DialogClose asChild>
          <Button aria-label="Close" size="icon">
            <Icon name="close" />
          </Button>
        </DialogClose>
      </div>
      {page === 'hosts' && (
        <>
          <div className="dialog-actions host-toolbar">
            <Button variant="default" onClick={pair}>
              <Icon name="plus" /> Add host
            </Button>
            <Button disabled={hosts.isFetching} onClick={() => void hosts.refetch()}>
              <Icon name="refresh" /> Refresh hosts
            </Button>
          </div>
          <ScrollArea>
            <div className="lan-panel">
              {!hosts.data && <ReadState result={hosts} label="hosts" />}
              {hosts.data?.length === 0 && (
                <EmptyState icon={Monitor}>
                  No paired hosts. Add a host to browse its folders.
                </EmptyState>
              )}
              {hosts.data?.length ? (
                <Rows>
                  {hosts.data?.map((item) => {
                    const count = checkouts.filter((checkout) => checkout.host === item.id).length
                    return (
                      <li key={item.id}>
                        <button
                          className="lan-list-button"
                          onClick={() => {
                            setSelected(item.id)
                            setSection('host')
                          }}
                        >
                          <Icon name="host" />
                          <div>
                            <strong>{item.name}</strong>
                            <small>
                              {count} {count === 1 ? 'checkout' : 'checkouts'}
                            </small>
                          </div>
                          <HostStatus online={item.online} />
                          <Icon name="right" />
                        </button>
                      </li>
                    )
                  })}
                </Rows>
              ) : null}
            </div>
          </ScrollArea>
          <div className="host-status">
            {hosts.data && hosts.isError && <ReadState result={hosts} label="hosts" />}
            {error && <ReadError>{error}</ReadError>}
          </div>
          <div className="dialog-actions lan-account">
            <span>Signed in as {account.username}</span>
            <Button disabled={busy} onClick={() => void run(() => account.signOut())}>
              Sign out
            </Button>
          </div>
        </>
      )}
      {page === 'pair' && (
        <>
          <ScrollArea>
            <div className="lan-panel">
              {busy && <PendingState>Creating pairing code…</PendingState>}
              {error && <ReadError>{error}</ReadError>}
              {pairing && !expiry && (
                <>
                  <p>
                    Run this command on the machine you want to pair. Enter the fingerprint and
                    pairing code when prompted.
                  </p>
                  <dl className="lan-details">
                    <dt>Command</dt>
                    <dd>
                      <code>repoperch-agent pair --gateway {pairing.gateway}</code>
                    </dd>
                    <dt>Trusted issuer fingerprint</dt>
                    <dd>
                      <code>{pairing.fingerprint}</code>
                    </dd>
                    <dt>Pairing code</dt>
                    <dd className="pairing-code">
                      <code>{pairing.code}</code>
                      <time dateTime={pairing.expiresAt}>
                        Expires at {new Date(pairing.expiresAt).toLocaleTimeString()}
                      </time>
                    </dd>
                  </dl>
                </>
              )}
              {!busy && expiry && <p>This pairing code has expired.</p>}
            </div>
          </ScrollArea>
          {pairing && !expiry && (
            <div className="dialog-actions">
              <Button
                variant="default"
                onClick={() => {
                  setPairing(undefined)
                  setSection('hosts')
                  void hosts.refetch()
                }}
              >
                Done
              </Button>
            </div>
          )}
          {!busy && (expiry || error) && (
            <div className="dialog-actions">
              <Button variant="outline" onClick={pair}>
                Create a new code
              </Button>
            </div>
          )}
        </>
      )}
      {page === 'host' && host && (
        <HostDetail
          key={host.id}
          {...{ account, host, registered, remove, open }}
          refresh={() => void hosts.refetch()}
          browse={() => browse(host.id)}
        />
      )}
    </>
  )
}

export function HostStatus({ online }: { online: boolean }) {
  return (
    <Badge className="lan-status" variant="outline">
      <span className={online ? 'dot' : 'dot offline'} />
      {online ? 'Connected' : 'Offline'}
    </Badge>
  )
}

const forgetWarning = (item: AnyCheckout) =>
  'Forget ' + item.path + ' and close its tab? Files on the host are kept.'

async function forgetRegistration(target: Target, signal: AbortSignal, csrf?: string) {
  await request(hostPath(target.host) + '/forget', z.unknown(), {
    method: 'POST',
    csrf,
    body: JSON.stringify({ target }),
    signal,
  })
}

function RemovalConfirmation({
  busy,
  text,
  action,
  confirm,
  cancel,
}: {
  busy: boolean
  text: string
  action: string
  confirm: () => void
  cancel: () => void
}) {
  const group = useRef<HTMLDivElement>(null)
  useEffect(() => group.current?.focus(), [])
  return (
    <div
      ref={group}
      className="lan-confirm"
      role="group"
      aria-label="Confirm removal"
      tabIndex={-1}
    >
      <p>{text}</p>
      <div className="lan-actions">
        <Button variant="destructive" disabled={busy} onClick={confirm}>
          {action}
        </Button>
        <Button variant="outline" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

export function CheckoutRows({
  registered,
  busy,
  open,
  onForget,
}: {
  registered: AnyCheckout[]
  busy?: boolean
  open: RepositoryActions['open']
  onForget?: (item: AnyCheckout) => void
}) {
  return (
    <>
      {onForget && <h3>Registered checkouts</h3>}
      {registered.length === 0 && (
        <EmptyState icon={FolderGit2}>No checkouts registered.</EmptyState>
      )}
      {registered.length > 0 && (
        <Rows>
          {registered.map((item) => (
            <li key={identity(item)} className={onForget ? 'lan-row-actions' : undefined}>
              <button className="lan-list-button" onClick={() => open(item)} disabled={busy}>
                <Icon name="open" />
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.path}</small>
                </div>
                {!onForget && <Icon name="right" />}
              </button>
              {onForget && (
                <Button
                  disabled={busy}
                  aria-label={'Forget ' + item.path}
                  onClick={() => onForget(item)}
                >
                  Forget
                </Button>
              )}
            </li>
          ))}
        </Rows>
      )}
    </>
  )
}

function HostDetail({
  account,
  host,
  registered,
  browse,
  refresh,
  remove,
  open,
}: {
  account: Account
  host: Host
  registered: AnyCheckout[]
  browse: () => void
  refresh: () => void
  remove: HostsProps['remove']
  open: HostsProps['open']
}) {
  const [rename, setRename] = useState(false)
  const [confirm, setConfirm] = useState<{ checkout?: AnyCheckout }>()
  const { busy, error, run } = useTask()

  function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name')).trim()
    if (!name) return
    void run(async (signal) => {
      await request(hostPath(host.id), z.unknown(), {
        method: 'PATCH',
        csrf: account.csrfToken,
        body: JSON.stringify({ name }),
        signal,
      })
      if (signal.aborted) return
      refresh()
      setRename(false)
    })
  }

  function confirmRemoval() {
    if (!confirm) return
    const target = confirm.checkout
    void run(async (signal) => {
      if (target) {
        const { host, repo, worktree } = target
        await forgetRegistration({ host, repo, worktree }, signal, account.csrfToken)
      } else {
        await request(hostPath(host.id), z.unknown(), {
          method: 'DELETE',
          csrf: account.csrfToken,
          signal,
        })
      }
      if (signal.aborted) return
      await remove(target ?? host.id)
      if (!signal.aborted) setConfirm(undefined)
    })
  }

  return (
    <>
      <ScrollArea>
        <div className="lan-panel">
          <div className="lan-actions">
            <HostStatus online={host.online} />
            <span className="lan-muted">
              {host.lastContact
                ? 'Last contact ' + new Date(host.lastContact).toLocaleString()
                : 'No contact yet'}
            </span>
          </div>
          {rename && (
            <form className="lan-inline-form" onSubmit={saveName}>
              <label htmlFor="host-name">Host name</label>
              <Input
                id="host-name"
                name="name"
                defaultValue={host.name}
                maxLength={80}
                autoFocus
                required
              />
              <Button variant="default" disabled={busy} type="submit">
                Save name
              </Button>
            </form>
          )}
          {confirm && (
            <RemovalConfirmation
              busy={busy}
              text={
                confirm.checkout
                  ? forgetWarning(confirm.checkout)
                  : 'Revoke access for ' +
                    host.name +
                    ' and close its tabs? The agent must pair again before it can reconnect.'
              }
              action={confirm.checkout ? 'Forget checkout' : 'Confirm revoke'}
              confirm={confirmRemoval}
              cancel={() => setConfirm(undefined)}
            />
          )}
          {error && <ReadError>{error}</ReadError>}
          <CheckoutRows
            {...{ registered, busy, open }}
            onForget={(item) => {
              setConfirm({ checkout: item })
              setRename(false)
            }}
          />
        </div>
      </ScrollArea>
      <div className="dialog-actions">
        <Button
          className="revoke-host"
          disabled={busy}
          onClick={() => {
            setConfirm({})
            setRename(false)
          }}
        >
          Revoke host
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            setRename(!rename)
            setConfirm(undefined)
          }}
        >
          Rename
        </Button>
        <Button variant="default" disabled={!host.online || busy} onClick={browse}>
          <Icon name="open" /> Browse folders
        </Button>
      </div>
    </>
  )
}
