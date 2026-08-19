import { cva, type VariantProps } from 'class-variance-authority'
import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill font-semibold',
  {
    variants: {
      tone: {
        neutral: 'bg-grey-100 text-grey-700',
        brand: 'bg-surface-brand-soft text-rose-700 dark:text-rose-300',
        success: 'bg-status-success-bg text-status-success-fg',
        warning: 'bg-status-warning-bg text-status-warning-fg',
        danger: 'bg-status-danger-bg text-status-danger-fg',
        info: 'bg-status-info-bg text-status-info-fg',
        solid: 'bg-action-primary text-ink-on-brand',
      },
      size: {
        sm: 'px-2 py-0.5 text-caption',
        md: 'px-3 py-1 text-body-sm',
      },
    },
    defaultVariants: {
      tone: 'neutral',
      size: 'md',
    },
  },
)

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {
  dot?: boolean
}

export function Badge({ className, tone, size, dot = false, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
