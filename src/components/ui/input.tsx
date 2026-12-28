import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      data-slot="input"
      className={cn(
        'h-7 w-full min-w-0 rounded-md border border-solid border-input bg-background px-2 text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground focus-visible:border-ring disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
