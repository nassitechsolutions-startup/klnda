import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// shadcn/ui pattern (CVA + Radix Slot for `asChild`), restyled with klnda's own tokens instead
// of shadcn's default palette — see src/styles/theme.css for what bg-action-primary etc. map to.
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap text-body-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary:
          'animate-gradient rounded-md bg-gradient-brand text-ink-on-brand shadow-brand-sm transition-transform active:scale-[.97] hover:shadow-brand',
        outline:
          'rounded-md border border-border bg-surface-card text-ink-strong hover:border-border-brand',
        ghost: 'rounded-md text-ink-muted hover:text-ink-strong',
      },
      size: {
        default: 'h-11 px-5',
        sm: 'h-9 px-4',
        lg: 'h-12.5 px-6',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends ComponentProps<'button'>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />
}
