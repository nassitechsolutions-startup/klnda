import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { cn } from '@/lib/utils'
import { daysInMonth, formatMonthLabel, isPastMonth, startOffsetMonday, unavailableDaysInMonth } from '../lib/calendar'

const DOW_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export function MiniCalendar({
  month,
  selectedDay,
  onSelectDay,
  onChangeMonth,
  className,
}: {
  month: Date
  selectedDay: number
  onSelectDay: (day: number) => void
  onChangeMonth: (delta: 1 | -1) => void
  className?: string
}) {
  const { t, i18n } = useTranslation()
  const today = new Date()
  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const total = daysInMonth(year, monthIndex)
  const offset = startOffsetMonday(year, monthIndex)
  const unavailable = unavailableDaysInMonth(year, monthIndex, today)
  const cells = [...Array(offset).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)]
  const prevMonthIndex = (monthIndex - 1 + 12) % 12
  const prevYear = monthIndex === 0 ? year - 1 : year
  const canGoPrev = !isPastMonth(prevYear, prevMonthIndex, today)

  return (
    <div className={cn('w-full rounded-lg border border-border-subtle bg-surface-card p-5 shadow-sm', className)}>
      <div className="mb-4 flex items-center justify-between">
        <span className="font-display text-h4 font-semibold text-ink-strong">
          {formatMonthLabel(month, i18n.language)}
        </span>
        <span className="flex gap-1 text-ink-muted">
          <button
            type="button"
            aria-label={t('booking.time.previousMonth')}
            disabled={!canGoPrev}
            onClick={() => onChangeMonth(-1)}
            className="rounded-pill px-2 py-0.5 hover:bg-grey-50 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Icon name="chevron-right" size={14} className="rotate-180" />
          </button>
          <button
            type="button"
            aria-label={t('booking.time.nextMonth')}
            onClick={() => onChangeMonth(1)}
            className="rounded-pill px-2 py-0.5 hover:bg-grey-50"
          >
            <Icon name="chevron-right" size={14} />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {DOW_KEYS.map((key) => (
          <div key={key} className="pb-1 text-center text-caption font-bold tracking-wider text-ink-subtle">
            {t(`booking.time.dow.${key}`)}
          </div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`empty-${i}`} />
          const off = unavailable.includes(day)
          const on = day === selectedDay
          return (
            <button
              key={day}
              type="button"
              disabled={off}
              onClick={() => onSelectDay(day)}
              className={cn(
                'h-9 rounded-pill text-body-sm font-medium transition-colors',
                on && 'bg-action-primary font-bold text-ink-on-brand shadow-brand-sm',
                !on && !off && 'bg-grey-50 text-ink hover:bg-rose-50',
                off && 'cursor-default text-grey-300',
              )}
            >
              {day}
            </button>
          )
        })}
      </div>
    </div>
  )
}
