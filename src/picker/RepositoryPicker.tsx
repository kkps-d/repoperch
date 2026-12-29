import { useCallback, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { checkoutSchema, inspectionSchema, type Checkout, type Host } from '@forkette/contracts'
import { Button } from '../components/ui/button'
import { DialogClose, DialogTitle } from '../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu'
import { Icon } from '../controls'
import { request } from '../data/api'
import type { AnyCheckout } from '../data/model'
import { FilePicker } from './FilePicker'
import { createPickerSource, hostPath } from './source'
import type { PickerPreview, PickerSelection } from './types'
import './repository-picker.css'

type Props = {
  host?: Host
  hosts?: Host[]
  selectHost: (id: string) => void
  csrf?: string
  checkouts: AnyCheckout[]
  add: (item: Checkout) => Promise<void>
  cancel: () => void
}

export function RepositoryPicker({ host, hosts, selectHost, ...props }: Props) {
  const hostId = host?.id ?? 'local'
  return (
    <>
      <div className="repository-picker-heading">
        <DialogTitle>Open repository</DialogTitle>
        {host && hosts ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="repository-picker-host">
                <Icon name="host" />
                <span className="truncate">{host.name}</span>
                <Icon name="down" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup value={hostId} onValueChange={selectHost}>
                {hosts.map((item) => (
                  <DropdownMenuRadioItem key={item.id} value={item.id} disabled={!item.online}>
                    {item.name} {!item.online && '(Offline)'}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="repository-picker-host">
            <Icon name="host" /> This computer
          </span>
        )}
        <DialogClose asChild>
          <Button aria-label="Close" size="icon">
            <Icon name="close" />
          </Button>
        </DialogClose>
      </div>
      {host?.online === false ? (
        <p role="status" className="repository-picker-offline">
          This host is offline. Reconnect to browse its folders.
        </p>
      ) : (
        <RepositoryFiles key={hostId} hostId={hostId} {...props} />
      )}
    </>
  )
}

function RepositoryFiles({
  hostId,
  csrf,
  checkouts,
  add,
  cancel,
}: Pick<Props, 'csrf' | 'checkouts' | 'add' | 'cancel'> & { hostId: string }) {
  const [source] = useState(() => {
    const parents = checkouts
      .filter((item) => item.host === hostId)
      .map((item) => item.path.replace(/[\\/][^\\/]+$/, ''))
    return createPickerSource(hostId, csrf, parents)
  })
  const path = hostPath(hostId)
  const inspect = useCallback(
    async (selection: PickerSelection, signal: AbortSignal): Promise<PickerPreview> => {
      const { data } = await request(path + '/inspect', inspectionSchema, {
        method: 'POST',
        csrf,
        body: JSON.stringify({ handle: selection.handle }),
        signal,
      })
      const { checkout, linked, branch, remote } = data
      if (checkout.target.host !== hostId) throw new Error('Unexpected host')
      const details: PickerPreview['details'] = []
      if (checkout.displayPath !== selection.displayPath)
        details.push(['Repository', checkout.displayPath])
      if (branch)
        details.push([
          'Branch',
          <span className="repository-picker-branch">
            <GitBranch size={14} aria-hidden /> {branch}
          </span>,
        ])
      if (remote) details.push(['Remote', remote])
      details.push(['Worktrees', linked.length + 1])
      return {
        kind: checkout.bare ? 'Bare repository' : 'Git repository',
        details,
        links: linked,
      }
    },
    [path, hostId, csrf],
  )

  async function register(selection: PickerSelection, signal: AbortSignal) {
    const { data } = await request(path + '/register', checkoutSchema, {
      method: 'POST',
      csrf,
      body: JSON.stringify({ handle: selection.handle }),
      signal,
    })
    if (data.target.host !== hostId) throw new Error('Unexpected host')
    if (!signal.aborted) await add(data)
  }

  return (
    <FilePicker
      mode="repository"
      source={source}
      inspect={inspect}
      onConfirm={register}
      onCancel={cancel}
      confirmLabel="Add and open"
    />
  )
}
