import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Alert({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(
        'flex items-start gap-2 rounded-md border border-solid border-border bg-card px-3 py-2',
        className,
      )}
      {...props}
    />
  )
}

export function AlertTitle(props: ComponentProps<'div'>) {
  return <div data-slot="alert-title" className="font-medium" {...props} />
}

export function AlertDescription(props: ComponentProps<'div'>) {
  return <div data-slot="alert-description" className="text-xs text-muted-foreground" {...props} />
}
