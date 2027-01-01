import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Empty({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty"
      className={cn(
        'flex flex-col items-center gap-2 p-4 text-center text-muted-foreground',
        className,
      )}
      {...props}
    />
  )
}

export function EmptyContent(props: ComponentProps<'div'>) {
  return (
    <div data-slot="empty-content" className="flex flex-wrap justify-center gap-2" {...props} />
  )
}
