import { Toaster as Sonner } from 'sonner'
import { CheckCircle2, AlertCircle, TriangleAlert } from 'lucide-react'
import type { CSSProperties } from 'react'

export function Toaster() {
  return (
    <Sonner
      theme="dark"
      duration={1800}
      position="bottom-right"
      icons={{
        success: <CheckCircle2 size={16} />,
        error: <AlertCircle size={16} />,
        warning: <TriangleAlert size={16} />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
    />
  )
}
