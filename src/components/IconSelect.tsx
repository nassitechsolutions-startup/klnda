import type { ComponentProps } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { cn } from '@/lib/utils'

// <select> counterpart to IconInput — same icon-prefixed bordered box, a bare <select> instead
// of an <input>.
export function IconSelect({
  icon,
  error,
  className,
  children,
  ...props
}: ComponentProps<'select'> & { icon: IconName; error?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-md border bg-surface-card px-3.5 has-[select:focus-visible]:border-rose-500 has-[select:focus-visible]:ring-3 has-[select:focus-visible]:ring-focus-ring',
        error ? 'border-status-danger-fg' : 'border-border',
        className,
      )}
    >
      <Icon name={icon} size={17} className="shrink-0 text-ink-subtle" />
      <select
        className="h-13 min-w-0 flex-1 cursor-pointer border-0 bg-transparent text-body text-ink-strong outline-none"
        {...props}
      >
        {children}
      </select>
    </div>
  )
}
