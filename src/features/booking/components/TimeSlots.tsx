import type { CSSProperties } from 'react'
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
  animated = false,
}: {
  slots: TimeSlot[]
  value: string
  onSelect: (time: string) => void
  columns?: number
  className?: string
  /** Pop the times in one after another (styles/animations.css); remount to replay. */
  animated?: boolean
}) {
  return (
    <div
      className={cn('grid gap-2', className)}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {slots.map((slot, index) => {
        const active = slot.time === value
        return (
          <button
            key={slot.time}
            type="button"
            disabled={slot.disabled}
            onClick={() => onSelect(slot.time)}
            style={animated ? ({ '--rise-delay': `${Math.min(index, 15) * 22}ms` } as CSSProperties) : undefined}
            className={cn(
              animated && 'slot-pop',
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
