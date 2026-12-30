import type { ComponentProps } from 'react'
import { ToggleGroup as Group } from 'radix-ui'
import { buttonVariants } from './button'
import { cn } from '@/lib/utils'

export function ToggleGroup(props: ComponentProps<typeof Group.Root>) {
  return (
    <Group.Root
      data-slot="toggle-group"
      {...props}
      className={cn('inline-flex items-center gap-0.5', props.className)}
    />
  )
}
export function ToggleGroupItem({ className, ...props }: ComponentProps<typeof Group.Item>) {
  return (
    <Group.Item
      data-slot="toggle-group-item"
      className={cn(
        buttonVariants(),
        'data-[state=on]:bg-selection data-[state=on]:text-primary',
        className,
      )}
      {...props}
    />
  )
}
