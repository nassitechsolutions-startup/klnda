import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'w-full resize-y rounded-md border border-border bg-surface-card px-3.5 py-3 text-body text-ink-strong outline-none transition-colors placeholder:text-ink-subtle focus-visible:border-border-brand disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  )
}
