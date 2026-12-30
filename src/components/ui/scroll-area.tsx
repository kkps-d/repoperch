import type { ComponentProps } from 'react'
import { ScrollArea as Primitive } from 'radix-ui'
import { cn } from '@/lib/utils'

export function ScrollArea({
  className,
  children,
  viewport,
  ...props
}: ComponentProps<typeof Primitive.Root> & {
  viewport?: ComponentProps<typeof Primitive.Viewport>
}) {
  return (
    <Primitive.Root
      data-slot="scroll-area"
      className={cn('relative min-h-0 min-w-0 overflow-hidden', className)}
      {...props}
    >
      <Primitive.Viewport
        data-slot="scroll-area-viewport"
        className="size-full [&>div]:!block"
        {...viewport}
      >
        {children}
      </Primitive.Viewport>
      <Primitive.Scrollbar orientation="vertical" className="flex w-2 touch-none select-none p-px">
        <Primitive.Thumb className="relative flex-1 rounded-full bg-scroll-thumb" />
      </Primitive.Scrollbar>
    </Primitive.Root>
  )
}
