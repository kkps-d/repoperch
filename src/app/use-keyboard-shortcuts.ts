import { useEffect } from 'react'
import type { WorkspaceState } from './use-workspace'

export const launchShortcut = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'

export function useKeyboardShortcuts({
  panel,
  preview,
  setPreview,
  searchable,
  commitSearch,
  narrow,
  hidden,
  drawer,
  setDrawer,
  state,
  update,
  show,
  canFind,
  find,
}: WorkspaceState) {
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        document.querySelector('[data-slot="sheet-content"]') ||
        document.querySelector(
          '[data-slot="dialog-content"]:not(.popup)[data-state="open"], .lan-popup[data-state="open"]',
        )
      )
        return
      if (event.key === 'Escape' && !panel) {
        if (preview) setPreview(false)
        else if (searchable && commitSearch.session.open && !narrow && !hidden)
          commitSearch.update({ open: false })
        else if (drawer) setDrawer(false)
        else if (state.expanded) update({ expanded: false })
      }
      if (launchShortcut(event)) {
        event.preventDefault()
        show('Open')
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'f' &&
        !panel &&
        canFind
      ) {
        event.preventDefault()
        find()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
}
