import { type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// Bordered standalone input (design system's core "Input" primitive) — for form fields.
// The Hero search bar uses a different, borderless-in-a-shared-box pattern and stays a bare
// <input>, since this component's own border/height would fight that compound layout.
export function Input({ className, type, ...props }: ComponentProps<'input'>) {
  return (
    <input
      type={type}
      className={cn(
        'h-11 w-full rounded-md border border-border bg-surface-card px-3.5 text-body text-ink-strong outline-none transition-colors placeholder:text-ink-subtle focus-visible:border-border-brand disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  )
}
