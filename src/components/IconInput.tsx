import type { ComponentProps, ReactNode } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/utils'

// Icon-prefixed bordered field: a bare <input> inside a manually-built bordered box (same
// pattern as the landing hero's search bar, see Input.tsx's header comment for why the
// standalone Input primitive doesn't fit this compound layout). Shared across features (auth,
// business onboarding, …) — see IconSelect for the <select> counterpart.
export function IconInput({
  icon,
  error,
  trailing,
  className,
  inputClassName,
  ...props
}: ComponentProps<'input'> & { icon: IconName; error?: boolean; trailing?: ReactNode; inputClassName?: string }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-md border bg-surface-card px-3.5 has-[input:focus-visible]:border-rose-500 has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-focus-ring',
        error ? 'border-status-danger-fg' : 'border-border',
        className,
      )}
    >
      <Icon name={icon} size={17} className="shrink-0 text-ink-subtle" />
      <input
        aria-invalid={error ? true : undefined}
        className={cn(
          'h-13 min-w-0 flex-1 border-0 bg-transparent text-body text-ink-strong outline-none placeholder:text-ink-subtle',
          inputClassName,
        )}
        {...props}
      />
      {trailing}
    </div>
  )
}
