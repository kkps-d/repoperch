import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

// Compact shadcn/ui button styled with the workspace palette.
const variants = cva(
  'inline-flex items-center justify-center rounded-sm px-3 py-1 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-[var(--raised)] text-[var(--mint)] hover:bg-[var(--hover)]',
        ghost: 'text-[var(--text)] hover:bg-[var(--hover)]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

export function Button({
  asChild,
  className,
  variant,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof variants> & { asChild?: boolean }) {
  const Component = asChild ? Slot : 'button'
  return (
    <Component data-slot="button" className={cn(variants({ variant }), className)} {...props} />
  )
}
