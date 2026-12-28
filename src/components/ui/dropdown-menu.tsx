import type { ComponentProps } from 'react'
import { DropdownMenu as Menu } from 'radix-ui'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export const DropdownMenu = Menu.Root
export const DropdownMenuTrigger = Menu.Trigger
export const DropdownMenuRadioGroup = Menu.RadioGroup

export function DropdownMenuContent({
  className,
  sideOffset = 4,
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        data-slot="dropdown-menu-content"
        collisionPadding={5}
        sideOffset={sideOffset}
        className={cn(
          'z-[100] max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[min(198px,96vw)] overflow-y-auto rounded-lg border border-solid border-border bg-popover p-1 text-popover-foreground shadow-lg outline-none',
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  )
}
const item =
  'relative flex min-h-[26px] cursor-default items-center gap-2 rounded-md px-2 outline-none select-none focus-visible:outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50'
export function DropdownMenuItem({ className, ...props }: ComponentProps<typeof Menu.Item>) {
  return <Menu.Item data-slot="dropdown-menu-item" className={cn(item, className)} {...props} />
}
export function DropdownMenuSeparator() {
  return <Menu.Separator className="my-1 h-px bg-border" />
}
function Indicator() {
  return (
    <Menu.ItemIndicator className="absolute left-2 inline-flex">
      <Check size={14} aria-hidden />
    </Menu.ItemIndicator>
  )
}
export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem className={cn(item, 'pl-7', className)} {...props}>
      <Indicator />
      {children}
    </Menu.RadioItem>
  )
}
export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem className={cn(item, 'pl-7', className)} {...props}>
      <Indicator />
      {children}
    </Menu.CheckboxItem>
  )
}
