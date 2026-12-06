import { useEffect, useState } from 'react'
import { SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/components/Icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import * as proApi from '../lib/proApi'
import type { AvailabilityDay } from '../lib/proApi'
import type { ProAppointment } from '../lib/proApi'

// spec §7.5: the business picks a day among the 5 proposable days, then a slot — only slots
// that genuinely fit the appointment's own duration (fitsAt, revalidated server-side on submit)
// are selectable; days with none are shown "full" and unclickable.
const PROPOSABLE_DAYS = 5

function dayLabel(dateKey: string, locale: string): { dow: string; num: string } {
  const date = new Date(`${dateKey}T00:00:00Z`)
  return {
    dow: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(date),
    num: new Intl.DateTimeFormat(locale, { day: '2-digit', timeZone: 'UTC' }).format(date),
  }
}

export function ProposeModal({
  open,
  appointment,
  submitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  appointment: ProAppointment | null
  submitting: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (date: string, time: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [days, setDays] = useState<AvailabilityDay[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [dayIndex, setDayIndex] = useState(0)
  const [time, setTime] = useState<string>()
  const [touched, setTouched] = useState(false)

  useEffect(() => {
    if (!open || !appointment) return
    setLoading(true)
    setDays(null)
    setDayIndex(0)
    setTime(undefined)
    setTouched(false)
    proApi
      .getProAvailability({ durationMinutes: appointment.service.durationMinutes, from: appointment.startsAt.slice(0, 10), days: PROPOSABLE_DAYS })
      .then((result) => setDays(result.days))
      .catch(() => setDays([]))
      .finally(() => setLoading(false))
  }, [open, appointment])

  function handleOpenChange(next: boolean) {
    if (!next) setTouched(false)
    onOpenChange(next)
  }

  function handleSubmit() {
    const day = days?.[dayIndex]
    if (!day || !time) {
      setTouched(true)
      return
    }
    onSubmit(day.date, time)
  }

  if (!appointment) return null

  const currentDay = days?.[dayIndex]
  const firstOpenIndex = days?.findIndex((d) => d.freeCount > 0) ?? -1

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pro.propose.title')}</DialogTitle>
          <DialogDescription>{t('pro.propose.note')}</DialogDescription>
        </DialogHeader>

        {loading || !days ? (
          <SectionLoading className="py-8" />
        ) : (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {days.map((day, index) => {
                const label = dayLabel(day.date, i18n.language)
                const full = day.freeCount === 0
                const active = index === dayIndex
                return (
                  <button
                    key={day.date}
                    type="button"
                    disabled={full}
                    onClick={() => {
                      setDayIndex(index)
                      setTime(undefined)
                      setTouched(false)
                    }}
                    className={cn(
                      'flex min-w-19 flex-none flex-col items-center gap-0.5 rounded-xl border px-3 py-2.5',
                      active ? 'border-transparent bg-gradient-brand text-ink-on-brand' : 'border-border-subtle bg-surface-card text-ink-strong',
                      full && 'cursor-not-allowed opacity-45',
                    )}
                  >
                    <span className="font-mono text-caption tracking-wider uppercase opacity-75">{label.dow}</span>
                    <span className="font-display text-h4 font-semibold tracking-[-.02em]">{label.num}</span>
                    <span className="font-mono text-caption opacity-80">
                      {full ? t('pro.propose.full') : t('pro.propose.free', { count: day.freeCount })}
                    </span>
                  </button>
                )
              })}
            </div>

            <div>
              <div className="font-mono text-caption font-medium tracking-widest text-ink-muted uppercase">
                {t('pro.propose.slotsLabel')} · {appointment.service.durationMinutes} {t('pro.propose.buffer')}
              </div>

              {!currentDay || currentDay.freeCount === 0 ? (
                <div className="mt-2.5 flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-border-subtle px-5 py-6 text-center">
                  <span className="grid size-10 place-items-center rounded-pill bg-surface-brand-soft text-rose-500">
                    <Icon name="calendar-x" size={18} />
                  </span>
                  <span className="text-body-sm font-semibold text-ink-strong">
                    {t('pro.propose.dayFullTitle', { duration: appointment.service.durationMinutes })}
                  </span>
                  {firstOpenIndex > -1 ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setDayIndex(firstOpenIndex)
                        setTime(undefined)
                      }}
                    >
                      {t('pro.propose.dayFullGoTo', { day: days[firstOpenIndex] ? dayLabel(days[firstOpenIndex].date, i18n.language).dow : '' })}
                    </Button>
                  ) : (
                    <span className="max-w-[34ch] text-caption text-ink-muted">{t('pro.propose.noneOpen')}</span>
                  )}
                </div>
              ) : (
                <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {currentDay.slots.map((slot) => (
                    <button
                      key={slot.time}
                      type="button"
                      disabled={!slot.available}
                      onClick={() => setTime(slot.time)}
                      className={cn(
                        'h-11 rounded-pill text-body-sm font-semibold transition-colors',
                        time === slot.time && 'bg-gradient-brand text-ink-on-brand',
                        time !== slot.time && slot.available && 'border border-border bg-surface-card text-ink-strong hover:border-border-brand',
                        !slot.available && 'border border-border-subtle bg-surface-sunken text-ink-subtle line-through',
                      )}
                    >
                      {slot.time}
                    </button>
                  ))}
                </div>
              )}
              {touched && !time && <div className="mt-2 text-caption text-status-danger-fg">{t('pro.propose.error')}</div>}
            </div>

            <div className="flex items-start gap-2.5 rounded-md border border-rose-500 bg-surface-brand-soft px-3.5 py-3 text-body-sm text-ink-strong">
              <Icon name="info" size={16} className="mt-0.5 shrink-0 text-rose-500" />
              <span>{t('pro.propose.note')}</span>
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            {t('pro.propose.cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || loading}>
            {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('pro.propose.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
