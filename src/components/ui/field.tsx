import { Slot } from '@radix-ui/react-slot'
import { useId, type ReactElement } from 'react'
import { cn } from '@/lib/utils'

// Label and hint/error live outside the input's own accessible name (via aria-describedby on
// the child, using Slot rather than a wrapping <label> around everything) — a <label> that also
// wraps the hint text would fold the hint into the input's accessible name, which is both wrong
// for screen readers and breaks exact-text queries like getByLabelText in tests.
export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label?: string
  hint?: string
  error?: string
  htmlFor: string
  children: ReactElement
  className?: string
}) {
  const descriptionId = useId()
  const description = error ?? hint

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-body-sm font-semibold text-ink-strong">
          {label}
        </label>
      )}
      <Slot aria-describedby={description ? descriptionId : undefined}>{children}</Slot>
      {description && (
        <span
          id={descriptionId}
          data-field-error={error ? '' : undefined}
          className={cn('text-caption', error ? 'text-status-danger-fg' : 'text-ink-muted')}
        >
          {description}
        </span>
      )}
    </div>
  )
}
