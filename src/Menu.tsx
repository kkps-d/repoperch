import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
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
  const menu = useRef<HTMLDivElement>(null)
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
  useLayoutEffect(() => {
    const el = menu.current
    if (!popup || !el) return
    const close = () => set(undefined)
    const outside = (e: Event) => {
      if (!el.contains(e.target as Node)) close()
    }
    el.style.left = Math.max(4, Math.min(popup.x, innerWidth - el.offsetWidth - 4)) + 'px'
    el.style.top = Math.max(4, Math.min(popup.y, innerHeight - el.offsetHeight - 4)) + 'px'
    el.querySelector('button')?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [popup])
  function dismiss() {
    set(undefined)
    popup?.trigger.focus({ preventScroll: true })
  }
  return (
    <MenuContext.Provider value={open}>
      {children}
      {popup && (
        <div
          className="context-menu"
          role="menu"
          ref={menu}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            e.stopPropagation()
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
            if (e.key === 'Escape' || e.key === 'Tab') {
              if (e.key === 'Escape') e.preventDefault()
              dismiss()
              return
            }
            const next = (
              {
                Home: 0,
                End: buttons.length - 1,
                ArrowDown: (i + 1) % buttons.length,
                ArrowUp: (i + buttons.length - 1) % buttons.length,
              } as Record<string, number>
            )[e.key]
            if (next !== undefined) {
              e.preventDefault()
              buttons[next].focus()
            }
          }}
        >
          {popup.items.map((item, i) =>
            item === null ? (
              <hr key={i} />
            ) : (
              item && (
                <button
                  key={item[0]}
                  role="menuitem"
                  tabIndex={-1}
                  onClick={() => {
                    dismiss()
                    if (popup.trigger.isConnected) item[1]()
                  }}
                >
                  {item[0]}
                </button>
              )
            ),
          )}
        </div>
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
