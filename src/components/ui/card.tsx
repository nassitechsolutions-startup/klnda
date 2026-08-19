import { cva, type VariantProps } from 'class-variance-authority'
import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const cardVariants = cva('rounded-xl shadow-sm', {
  variants: {
    tone: {
      default: 'border border-border-subtle bg-surface-card',
      soft: 'border border-border-brand-soft bg-surface-brand-soft',
      sunken: 'border border-border-subtle bg-surface-sunken',
    },
  },
  defaultVariants: {
    tone: 'default',
  },
})

export interface CardProps extends ComponentProps<'div'>, VariantProps<typeof cardVariants> {}

export function Card({ className, tone, ...props }: CardProps) {
  return <div className={cn(cardVariants({ tone }), className)} {...props} />
}
