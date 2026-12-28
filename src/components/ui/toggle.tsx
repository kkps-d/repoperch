import type { ComponentProps } from 'react'
import { Toggle as TogglePrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'
import { buttonVariants } from './button'
export function Toggle({ className, ...props }: ComponentProps<typeof TogglePrimitive.Root>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(
        buttonVariants(),
        'data-[state=on]:bg-selection data-[state=on]:text-primary',
        className,
      )}
      {...props}
    />
  )
}
