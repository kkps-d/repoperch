import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        'min-w-0 cursor-pointer rounded-md border border-solid border-input bg-background px-2 py-1 text-foreground focus-visible:border-ring disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
