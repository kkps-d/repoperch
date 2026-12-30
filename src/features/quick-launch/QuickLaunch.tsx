import { useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Icon, type Symbol as IconName } from '@/components/controls'
import { identity, type AnyCheckout } from '@/data/model'

export type LaunchCommand = { name: string; icon: IconName; run: () => void }

type Props = {
  commands: LaunchCommand[]
  targets: AnyCheckout[]
  hostName: (id: string) => string
  hostOffline: (id: string) => boolean
  registered: boolean
  open: (index: number) => void
  close: () => void
  browseFolders?: () => void
}

export function QuickLaunch({
  commands,
  targets,
  hostName,
  hostOffline,
  registered,
  open,
  close,
  browseFolders,
}: Props) {
  const [query, setQuery] = useState('')
  const [launchValue, setLaunchValue] = useState('')
  const matchingCommands = commands.filter((command) =>
    command.name.toLowerCase().includes(query.toLowerCase()),
  )
  const results = targets
    .map((item, index) => ({ ...item, index }))
    .filter((item) =>
      (
        hostName(item.host) +
        ' ' +
        item.name +
        ' ' +
        (item.live ? '' : item.branch) +
        ' ' +
        item.path
      )
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
  function navigateLaunch(event: ReactKeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return
    const right = event.key === 'ArrowRight'
    if (event.target instanceof HTMLInputElement && event.target.value) {
      const { selectionStart, selectionEnd, value } = event.target
      if (selectionStart !== selectionEnd || selectionStart !== (right ? value.length : 0)) return
    }
    const checkoutValues = results.map((item) => 'checkout-' + item.index)
    const commandValues = matchingCommands.map((command) => command.name)
    const from = right ? checkoutValues : commandValues
    const to = right ? commandValues : checkoutValues
    const index = from.indexOf(launchValue)
    if (index < 0 || !to.length) return
    event.preventDefault()
    setLaunchValue(to[Math.min(index, to.length - 1)])
  }
  return (
    <>
      <Command
        label="Search repositories and commands"
        loop
        shouldFilter={false}
        value={launchValue}
        onValueChange={setLaunchValue}
        onKeyDown={navigateLaunch}
      >
        <CommandInput
          value={query}
          placeholder="Search repositories and commands"
          onValueChange={(value) => {
            setQuery(value)
            setLaunchValue('')
          }}
        />
        <CommandList>
          {!results.length && !matchingCommands.length && (
            <CommandEmpty>No repositories or commands found</CommandEmpty>
          )}
          {results.length > 0 && (
            <ScrollArea>
              <CommandGroup heading={registered ? 'Registered checkouts' : 'Recent repositories'}>
                {results.map((item) => (
                  <CommandItem
                    key={identity(item)}
                    value={'checkout-' + item.index}
                    onSelect={() => open(item.index)}
                  >
                    <Icon name="host" />
                    <span className="truncate" title={hostName(item.host) + ' / ' + item.name}>
                      {hostName(item.host)} / <strong>{item.name}</strong>
                      {hostOffline(item.host) && ' · Offline'}
                    </span>
                    <code className="truncate" title={item.path}>
                      {item.path}
                    </code>
                  </CommandItem>
                ))}
              </CommandGroup>
            </ScrollArea>
          )}
          {matchingCommands.length > 0 && (
            <ScrollArea>
              <CommandGroup heading="Commands">
                {matchingCommands.map((command) => (
                  <CommandItem
                    key={command.name}
                    value={command.name}
                    onSelect={() => {
                      close()
                      command.run()
                    }}
                  >
                    <Icon name={command.icon} />
                    {command.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </ScrollArea>
          )}
        </CommandList>
      </Command>
      <div className="quick-launch-actions">
        {browseFolders && (
          <Button
            onClick={() => {
              close()
              browseFolders()
            }}
          >
            <Icon name="folder" /> Browse folders
          </Button>
        )}
        <span>
          <kbd>↑↓</kbd> Navigate
        </span>
        {results.length > 0 && matchingCommands.length > 0 && (
          <span>
            <kbd>←→</kbd> Switch column
          </span>
        )}
        <span>
          <kbd>Enter</kbd> Select
        </span>
      </div>
    </>
  )
}
