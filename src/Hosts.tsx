import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { z } from 'zod'
import {
  checkoutSchema,
  directorySchema,
  inspectionSchema,
  locationsSchema,
  pairingSchema,
  type Checkout,
  type Directory,
  type DirectoryLocation,
  type Host,
  type Inspection,
  type Pairing,
  type Target,
} from '@forkette/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from './components/ui/dialog'
import { Input } from './components/ui/input'
import { Icon } from './controls'
import { ApiError, request } from './data/api'
import { identity, type AnyCheckout } from './data/model'
import { ReadState } from './ReadState'
import type { Account } from './Session'

const hostPath = (host: string) => '/hosts/' + encodeURIComponent(host)
type Section = 'hosts' | 'host' | 'browse' | 'pair'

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

type HostsProps = {
  account: Account
  hosts: UseQueryResult<Host[]>
  checkouts: AnyCheckout[]
  close: () => void
  add: (item: Checkout) => Promise<void>
  remove: (target: string | Target) => Promise<void>
  open: (item: AnyCheckout) => void
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="lan-rows">{children}</ul>
}

export function HostsDialog({ close, ...props }: HostsProps) {
  const opener = useRef(document.activeElement)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        className="popup lan-popup"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement && opener.current.isConnected)
            opener.current.focus()
        }}
      >
        <HostsPanel {...props} close={close} />
      </DialogContent>
    </Dialog>
  )
}

function HostsPanel({ account, hosts, checkouts, close, add, remove, open }: HostsProps) {
  const [section, setSection] = useState<Section>('hosts')
  const [selected, setSelected] = useState('')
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
          <Button
            variant="outline"
            aria-label={page === 'browse' ? 'Back to ' + host?.name : 'Back to Hosts'}
            onClick={() => setSection(page === 'browse' ? 'host' : 'hosts')}
          >
            <Icon name="left" />
          </Button>
        )}
        <DialogTitle className="lan-title">
          {page === 'pair'
            ? 'Add host'
            : page === 'browse'
              ? 'Browse folders'
              : page === 'host'
                ? host?.name
                : 'Hosts'}
        </DialogTitle>
        <DialogClose asChild>
          <Button aria-label="Close" size="icon">
            <Icon name="close" />
          </Button>
        </DialogClose>
      </div>
      <div className="lan-panel">
        {page === 'hosts' && (
          <>
            <div className="lan-actions">
              <Button variant="default" onClick={pair}>
                <Icon name="plus" /> Add host
              </Button>
              <Button
                variant="outline"
                disabled={hosts.isFetching}
                onClick={() => void hosts.refetch()}
              >
                <Icon name="refresh" /> Refresh hosts
              </Button>
            </div>
            {hosts.isError || !hosts.data ? <ReadState result={hosts} label="hosts" /> : null}
            {hosts.data?.length === 0 && <p>No paired hosts. Add a host to browse its folders.</p>}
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
                      <HostStatus host={item} />
                      <Icon name="right" />
                    </button>
                  </li>
                )
              })}
            </Rows>
            <div className="lan-account">
              <span>Signed in as {account.username}</span>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void run(() => account.signOut())}
              >
                Sign out
              </Button>
            </div>
            {error && (
              <p className="lan-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
        {page === 'pair' && (
          <>
            {busy && <p role="status">Creating pairing code…</p>}
            {error && (
              <p className="lan-error" role="alert">
                {error}
              </p>
            )}
            {pairing && !expiry && (
              <>
                <p>
                  Run this command on the machine you want to pair. Enter the fingerprint and
                  pairing code when prompted.
                </p>
                <dl className="lan-details">
                  <dt>Command</dt>
                  <dd>
                    <code>forkette-agent pair --gateway {pairing.gateway}</code>
                  </dd>
                  <dt>Trusted issuer fingerprint</dt>
                  <dd>
                    <code>{pairing.fingerprint}</code>
                  </dd>
                  <dt>Pairing code</dt>
                  <dd>
                    <code>{pairing.code}</code>
                  </dd>
                  <dt>Expires</dt>
                  <dd>
                    <time dateTime={pairing.expiresAt}>
                      {new Date(pairing.expiresAt).toLocaleTimeString()}
                    </time>
                  </dd>
                </dl>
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
              </>
            )}
            {!busy && (expiry || error) && (
              <>
                {expiry && <p>This pairing code has expired.</p>}
                <Button variant="outline" onClick={pair}>
                  Create a new code
                </Button>
              </>
            )}
          </>
        )}
        {page === 'host' && host && (
          <HostDetail
            key={host.id}
            {...{ account, host, registered, remove, open }}
            refresh={() => void hosts.refetch()}
            browse={() => setSection('browse')}
          />
        )}
        {page === 'browse' && host && (
          <FolderBrowser
            key={host.id}
            {...{ account, host }}
            add={async (item) => {
              await add(item)
              close()
            }}
          />
        )}
      </div>
    </>
  )
}

function HostStatus({ host }: { host: Host }) {
  return (
    <Badge className="lan-status" variant="outline">
      <span className={'dot' + (host.online ? '' : ' offline')} />
      {host.online ? 'Connected' : 'Offline'}
    </Badge>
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

  function removeRegistration() {
    if (!confirm) return
    const target = confirm.checkout
    void run(async (signal) => {
      if (target)
        await request(hostPath(host.id) + '/forget', z.unknown(), {
          method: 'POST',
          csrf: account.csrfToken,
          body: JSON.stringify({
            target: { host: target.host, repo: target.repo, worktree: target.worktree },
          }),
          signal,
        })
      else
        await request(hostPath(host.id), z.unknown(), {
          method: 'DELETE',
          csrf: account.csrfToken,
          signal,
        })
      if (signal.aborted) return
      await remove(target ?? host.id)
      if (!signal.aborted) setConfirm(undefined)
    })
  }

  return (
    <>
      <div className="lan-actions">
        <HostStatus host={host} />
        <span className="lan-muted">
          {host.lastContact
            ? 'Last contact ' + new Date(host.lastContact).toLocaleString()
            : 'No contact yet'}
        </span>
      </div>
      <div className="lan-actions">
        <Button variant="default" disabled={!host.online || busy} onClick={browse}>
          <Icon name="folder" /> Browse folders
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            setRename(!rename)
            setConfirm(undefined)
          }}
        >
          Rename
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            setConfirm({})
            setRename(false)
          }}
        >
          Revoke host
        </Button>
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
        <div className="lan-confirm" role="group" aria-label="Confirm removal">
          <p>
            {confirm.checkout
              ? 'Forget ' +
                confirm.checkout.path +
                ' and close its tab? Files on the host are kept.'
              : 'Revoke access for ' +
                host.name +
                ' and close its tabs? The agent must pair again before it can reconnect.'}
          </p>
          <div className="lan-actions">
            <Button variant="destructive" disabled={busy} onClick={removeRegistration}>
              {confirm.checkout ? 'Forget checkout' : 'Confirm revoke'}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(undefined)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className="lan-error" role="alert">
          {error}
        </p>
      )}
      <h3>Registered checkouts</h3>
      {registered.length === 0 && <p>No checkouts registered.</p>}
      <Rows>
        {registered.map((item) => (
          <li key={identity(item)} className="lan-row-actions">
            <button className="lan-list-button" onClick={() => open(item)}>
              <Icon name="open" />
              <div>
                <strong>{item.name}</strong>
                <small>{item.path}</small>
              </div>
            </button>
            <Button
              variant="outline"
              disabled={busy}
              aria-label={'Forget ' + item.path}
              onClick={() => {
                setConfirm({ checkout: item })
                setRename(false)
              }}
            >
              Forget
            </Button>
          </li>
        ))}
      </Rows>
    </>
  )
}

function FolderBrowser({
  account,
  host,
  add,
}: {
  account: Account
  host: Host
  add: HostsProps['add']
}) {
  const { busy, error, run } = useTask()
  const [roots, setRoots] = useState<DirectoryLocation[]>()
  const [dir, setDir] = useState<Directory>()
  const [hidden, setHidden] = useState(false)
  const [inspected, setInspected] = useState<{ item: Inspection; handle: string }>()
  const path = hostPath(host.id)
  const csrf = account.csrfToken

  function loadLocations() {
    setDir(undefined)
    setInspected(undefined)
    void run(async (signal) => {
      const { data } = await request(path + '/locations', locationsSchema, { signal })
      if (!signal.aborted) setRoots(data.items)
    })
  }

  useEffect(loadLocations, [path])

  function browse(handle: string, showHidden = hidden, cursor?: string) {
    setInspected(undefined)
    setHidden(showHidden)
    void run(async (signal) => {
      try {
        const { data } = await request(path + '/browse', directorySchema, {
          method: 'POST',
          csrf,
          body: JSON.stringify({ handle, hidden: showHidden, cursor }),
          signal,
        })
        if (!signal.aborted)
          setDir(cursor && dir ? { ...data, items: [...dir.items, ...data.items] } : data)
      } catch (issue) {
        if (!signal.aborted) setHidden(hidden)
        throw issue
      }
    })
  }

  function inspect(handle: string) {
    setInspected(undefined)
    void run(async (signal) => {
      const { data } = await request(path + '/inspect', inspectionSchema, {
        method: 'POST',
        csrf,
        body: JSON.stringify({ handle }),
        signal,
      })
      if (!signal.aborted) setInspected({ item: data, handle })
    })
  }

  function register() {
    if (!inspected) return
    void run(async (signal) => {
      const { data } = await request(path + '/register', checkoutSchema, {
        method: 'POST',
        csrf,
        body: JSON.stringify({ handle: inspected.handle }),
        signal,
      })
      if (data.target.host !== host.id) throw new Error('Unexpected host')
      if (!signal.aborted) await add(data)
    })
  }

  const listingDisabled = busy || !host.online
  return (
    <>
      <div className="lan-actions">
        <span>{host.name}</span>
        <HostStatus host={host} />
        <Button variant="outline" onClick={loadLocations} disabled={listingDisabled}>
          Locations
        </Button>
      </div>
      {!host.online && <p role="status">This host is offline. Reconnect to browse its folders.</p>}
      {error && (
        <p className="lan-error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">Reading {host.name}…</p>}
      {dir ? (
        <>
          <nav className="lan-actions" aria-label="Folder path">
            {dir.breadcrumbs.map((location, index) =>
              index === dir.breadcrumbs.length - 1 ? (
                <strong key={location.displayPath} aria-current="location">
                  {location.name}
                </strong>
              ) : (
                <Button
                  key={location.displayPath}
                  onClick={() => browse(location.handle)}
                  disabled={listingDisabled}
                >
                  {location.name} <Icon name="right" />
                </Button>
              ),
            )}
          </nav>
          <div className="lan-actions">
            <Button
              variant="outline"
              onClick={() => dir.parent && browse(dir.parent.handle)}
              disabled={listingDisabled || !dir.parent}
            >
              <Icon name="up" /> Parent folder
            </Button>
            <Button
              variant="outline"
              onClick={() => inspect(dir.location.handle)}
              disabled={listingDisabled}
            >
              Inspect this folder
            </Button>
            <label className="lan-checkbox">
              <input
                type="checkbox"
                checked={hidden}
                onChange={(event) => browse(dir.location.handle, event.target.checked)}
                disabled={listingDisabled}
              />{' '}
              Show hidden entries
            </label>
          </div>
          {inspected && (
            <div className="lan-confirm">
              <strong>{inspected.item.checkout.name}</strong>
              <p>{inspected.item.checkout.displayPath}</p>
              <p>{inspected.item.checkout.bare ? 'Bare repository' : 'Working checkout'}</p>
              <Button variant="default" disabled={listingDisabled} onClick={register}>
                Add and open
              </Button>
              {inspected.item.linked.length > 0 && <h3>Linked worktrees</h3>}
              <Rows>
                {inspected.item.linked.map((location) => (
                  <li key={location.displayPath}>
                    <Button
                      variant="outline"
                      title={location.displayPath}
                      onClick={() => inspect(location.handle)}
                      disabled={listingDisabled}
                    >
                      Inspect {location.displayPath}
                    </Button>
                  </li>
                ))}
              </Rows>
            </div>
          )}
          {dir.items.length === 0 && <p>This folder is empty.</p>}
          <Rows>
            {dir.items.map((item) => (
              <li key={item.name} className="lan-row-actions">
                {item.handle ? (
                  <button
                    className="lan-list-button"
                    disabled={listingDisabled}
                    onClick={() => browse(item.handle!)}
                  >
                    <Icon name="folder" /> <span>{item.name}</span>
                  </button>
                ) : (
                  <div className="lan-list-button">
                    <Icon name="file" /> {item.name}
                    <small>{item.kind}</small>
                  </div>
                )}
                {item.handle && item.candidate && (
                  <Button
                    variant="outline"
                    disabled={listingDisabled}
                    onClick={() => inspect(item.handle!)}
                    aria-label={'Inspect ' + item.name}
                  >
                    Inspect
                  </Button>
                )}
              </li>
            ))}
          </Rows>
          {dir.nextCursor && (
            <Button
              variant="outline"
              disabled={listingDisabled}
              onClick={() => browse(dir.location.handle, hidden, dir.nextCursor!)}
            >
              More entries
            </Button>
          )}
        </>
      ) : (
        <Rows>
          {roots?.map((location) => (
            <li key={location.displayPath}>
              <button
                className="lan-list-button"
                onClick={() => browse(location.handle)}
                disabled={listingDisabled}
              >
                <Icon name="folder" />
                <div>
                  <strong>{location.name}</strong>
                  <small>{location.displayPath}</small>
                </div>
                <Icon name="right" />
              </button>
            </li>
          ))}
        </Rows>
      )}
    </>
  )
}
