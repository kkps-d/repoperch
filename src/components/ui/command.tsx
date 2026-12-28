import type { ComponentProps } from 'react'
import { Command as Primitive } from 'cmdk'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Command({ className, ...props }: ComponentProps<typeof Primitive>) {
  return (
    <Primitive
      data-slot="command"
      className={cn(
        'flex w-full flex-col overflow-hidden rounded-lg bg-popover text-popover-foreground',
        className,
      )}
      {...props}
    />
  )
}
export function CommandInput({ className, ...props }: ComponentProps<typeof Primitive.Input>) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded-md border border-solid border-input bg-background px-2 focus-within:border-ring">
      <Search aria-hidden size={15} />
      <Primitive.Input
        data-slot="command-input"
        className={cn('h-8 w-full bg-transparent focus-visible:outline-none', className)}
        {...props}
      />
    </div>
  )
}
export function CommandList(props: ComponentProps<typeof Primitive.List>) {
  return (
    <Primitive.List
      data-slot="command-list"
      className="max-h-[min(65dvh,480px)] overflow-y-auto"
      {...props}
    />
  )
}
export function CommandGroup(props: ComponentProps<typeof Primitive.Group>) {
  return (
    <Primitive.Group
      data-slot="command-group"
      className="[&_[cmdk-group-heading]]:p-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
      {...props}
    />
  )
}
export function CommandItem(props: ComponentProps<typeof Primitive.Item>) {
  return (
    <Primitive.Item
      data-slot="command-item"
      className="flex min-h-[30px] cursor-pointer items-center gap-2 rounded-md px-2 select-none data-[selected=true]:bg-selection data-[selected=true]:text-foreground [&_span]:ml-auto [&_span]:text-xs [&_span]:text-muted-foreground"
      {...props}
    />
  )
}
export function CommandEmpty(props: ComponentProps<typeof Primitive.Empty>) {
  return (
    <Primitive.Empty
      data-slot="command-empty"
      className="p-4 text-center text-muted-foreground"
      {...props}
    />
  )
}
