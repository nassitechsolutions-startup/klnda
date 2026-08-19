import { cn } from '@/lib/utils'

export interface TimeSlot {
  time: string
  disabled?: boolean
}

export function TimeSlots({
  slots,
  value,
  onSelect,
  columns = 3,
  className,
}: {
  slots: TimeSlot[]
  value: string
  onSelect: (time: string) => void
  columns?: number
  className?: string
}) {
  return (
    <div
      className={cn('grid gap-2', className)}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {slots.map((slot) => {
        const active = slot.time === value
        return (
          <button
            key={slot.time}
            type="button"
            disabled={slot.disabled}
            onClick={() => onSelect(slot.time)}
            className={cn(
              'h-(--control-h-md) rounded-pill text-body-sm font-semibold transition-colors',
              active && 'bg-action-primary text-ink-on-brand shadow-brand-sm',
              !active &&
                !slot.disabled &&
                'border border-border bg-surface-card text-ink-strong hover:border-border-brand',
              slot.disabled && 'border border-border-subtle bg-grey-50 text-grey-300',
            )}
          >
            {slot.time}
          </button>
        )
      })}
    </div>
  )
}
