import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'

type Item = [label: string, run: () => void] | false | null
type Open = (event: MouseEvent, items: Item[], trigger?: HTMLElement) => void
const MenuContext = createContext<Open>(() => {})
export const useMenu = () => useContext(MenuContext)

type Popup = { x: number; y: number; trigger: HTMLElement; items: Item[] }

export function MenuProvider({ children }: { children: ReactNode }) {
  const [popup, set] = useState<Popup>()
  const open: Open = (event, items, trigger = event.currentTarget as HTMLElement) => {
    event.preventDefault()
    event.stopPropagation()
    const box = trigger.getBoundingClientRect()
    const pointer = event.clientX || event.clientY
    set({
      trigger,
      items,
      x: pointer ? event.clientX : box.left + 10,
      y: pointer ? event.clientY : box.bottom,
    })
  }
  useEffect(() => {
    if (!popup) return
    const close = () => set(undefined)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [popup])
  return (
    <MenuContext.Provider value={open}>
      {children}
      {popup && (
        <DropdownMenu
          open
          modal={false}
          onOpenChange={(shown) => {
            if (!shown) set(undefined)
          }}
        >
          {/* A point anchor lets virtual rows share a single menu instance. */}
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden
              tabIndex={-1}
              style={{ position: 'fixed', left: popup.x, top: popup.y, width: 0, height: 0 }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            aria-label="Context actions"
            align="start"
            sideOffset={0}
            loop
            onContextMenu={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              if (
                !document.querySelector(
                  '[data-slot="dialog-content"]:not([data-state="closed"])',
                ) ||
                popup.trigger.closest('[role="dialog"]')
              )
                popup.trigger.focus({ preventScroll: true })
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Tab') {
                e.preventDefault()
                set(undefined)
              }
            }}
          >
            {popup.items.map((item, i) =>
              item === null ? (
                <DropdownMenuSeparator key={i} />
              ) : (
                item && (
                  <DropdownMenuItem
                    key={item[0]}
                    onSelect={() => {
                      if (popup.trigger.isConnected) {
                        popup.trigger.focus({ preventScroll: true })
                        item[1]()
                      }
                    }}
                  >
                    {item[0]}
                  </DropdownMenuItem>
                )
              ),
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </MenuContext.Provider>
  )
}

export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    window.prompt('Clipboard unavailable. Copy the selected text manually.', value)
  }
}
