import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Logo } from '@/components/Logo'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTheme } from '@/hooks/useTheme'
import { BookingConfirmation } from './components/BookingConfirmation'
import { BookingSummary } from './components/BookingSummary'
import { MiniCalendar } from './components/MiniCalendar'
import { ServiceCard } from './components/ServiceCard'
import { Stepper } from './components/Stepper'
import { type TimeSlot, TimeSlots } from './components/TimeSlots'
import { getBusinessBySlug } from './data'
import { formatBookingDate } from './lib/calendar'

const SLOTS: TimeSlot[] = [
  { time: '09:00' },
  { time: '09:30' },
  { time: '10:00' },
  { time: '10:15', disabled: true },
  { time: '10:30' },
  { time: '11:00' },
  { time: '11:30', disabled: true },
  { time: '14:00' },
  { time: '14:30' },
  { time: '15:00' },
  { time: '15:30', disabled: true },
  { time: '16:00' },
]
const DEFAULT_TIME = SLOTS.find((slot) => !slot.disabled)?.time ?? SLOTS[0].time

export function BookingPage() {
  const { slug = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
  const business = getBusinessBySlug(slug)

  const today = useMemo(() => new Date(), [])
  const [step, setStep] = useState(0)
  const [serviceId, setServiceId] = useState(business?.services[0]?.id)
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDay, setSelectedDay] = useState(today.getDate())
  const [time, setTime] = useState(DEFAULT_TIME)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [mobile, setMobile] = useState('')
  const [notes, setNotes] = useState('')
  const [reminderOptIn, setReminderOptIn] = useState(true)
  const [done, setDone] = useState(false)

  const service = business?.services.find((s) => s.id === serviceId) ?? business?.services[0]
  const selectedDate = new Date(month.getFullYear(), month.getMonth(), selectedDay)
  const whenLabel = `${formatBookingDate(selectedDate, i18n.language)} · ${time}`
  const detailsValid = firstName.trim() !== '' && lastName.trim() !== '' && email.trim() !== ''
  const steps = t('booking.steps', { returnObjects: true }) as string[]

  function handleChangeMonth(delta: 1 | -1) {
    setMonth((current) => {
      const next = new Date(current.getFullYear(), current.getMonth() + delta, 1)
      setSelectedDay(next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth() ? today.getDate() : 1)
      return next
    })
  }

  function handleNext() {
    if (step === 2) {
      setDone(true)
      return
    }
    setStep((s) => s + 1)
  }

  function handleBookAnother() {
    setDone(false)
    setStep(0)
  }

  if (!business || !service) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface-page px-6 text-center">
        <div>
          <h1 className="font-display text-h2 text-ink-strong">{t('booking.notFound.title')}</h1>
          <p className="mt-3 text-ink-muted">{t('booking.notFound.body')}</p>
          <Button asChild className="mt-6">
            <Link to="/">{t('booking.notFound.home')}</Link>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      <div className="relative overflow-hidden border-b border-border-subtle">
        <FluidHeroBackground />
        <div className="relative mx-auto flex max-w-240 items-center gap-5 px-6 py-10">
          <Avatar name={business.name} size={60} />
          <div>
            <h1 className="font-display text-h1 text-ink-strong">{business.name}</h1>
            <div className="mt-1 flex flex-wrap gap-4 text-body-sm text-ink-muted">
              <span className="flex items-center gap-1.5">
                <Icon name="map-pin" size={15} />
                {business.address}
              </span>
              <span className="flex items-center gap-1.5">
                <Icon name="clock" size={15} />
                {business.timezone}
              </span>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <Badge tone="success" dot className="hidden sm:inline-flex">
              {t('booking.badge')}
            </Badge>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Theme"
              className="grid size-9 shrink-0 place-items-center rounded-md border border-border-subtle bg-surface-card/80 text-ink-muted backdrop-blur-sm transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-240 flex-1 px-6 py-8 pb-16">
        {done ? (
          <BookingConfirmation service={service} whenLabel={whenLabel} onBookAnother={handleBookAnother} />
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
            <Card className="p-8">
              <div className="mb-6">
                <Stepper step={step} labels={steps} />
              </div>

              {step === 0 && (
                <div role="radiogroup" aria-label={t('booking.service.title')} className="flex flex-col gap-3">
                  <h2 className="mb-2 font-display text-h3 text-ink-strong">{t('booking.service.title')}</h2>
                  {business.services.map((s) => (
                    <ServiceCard key={s.id} service={s} selected={s.id === service.id} onSelect={() => setServiceId(s.id)} />
                  ))}
                </div>
              )}

              {step === 1 && (
                <div>
                  <h2 className="mb-5 font-display text-h3 text-ink-strong">{t('booking.time.title')}</h2>
                  <div className="grid gap-6 sm:grid-cols-[minmax(0,308px)_1fr]">
                    <MiniCalendar
                      month={month}
                      selectedDay={selectedDay}
                      onSelectDay={setSelectedDay}
                      onChangeMonth={handleChangeMonth}
                      className="border-none bg-surface-sunken shadow-none"
                    />
                    <div>
                      <div className="mb-3 text-body-sm font-semibold text-ink-strong capitalize">
                        {formatBookingDate(selectedDate, i18n.language)}
                      </div>
                      <TimeSlots slots={SLOTS} value={time} onSelect={setTime} columns={3} />
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="flex flex-col gap-4">
                  <h2 className="font-display text-h3 text-ink-strong">{t('booking.details.title')}</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t('booking.details.firstName')} htmlFor="firstName">
                      <Input
                        id="firstName"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder={t('booking.details.firstNamePlaceholder')}
                      />
                    </Field>
                    <Field label={t('booking.details.lastName')} htmlFor="lastName">
                      <Input
                        id="lastName"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder={t('booking.details.lastNamePlaceholder')}
                      />
                    </Field>
                  </div>
                  <Field label={t('booking.details.email')} htmlFor="email" hint={t('booking.details.emailHint')}>
                    <Input
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('booking.details.emailPlaceholder')}
                    />
                  </Field>
                  <Field label={t('booking.details.mobile')} htmlFor="mobile" hint={t('booking.details.mobileHint')}>
                    <Input
                      id="mobile"
                      type="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder={t('booking.details.mobilePlaceholder')}
                    />
                  </Field>
                  <Field label={t('booking.details.notes')} htmlFor="notes">
                    <Textarea
                      id="notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t('booking.details.notesPlaceholder')}
                    />
                  </Field>
                  <div className="flex items-center gap-3">
                    <Checkbox
                      id="reminder"
                      checked={reminderOptIn}
                      onCheckedChange={(checked) => setReminderOptIn(checked === true)}
                    />
                    <label htmlFor="reminder" className="text-body text-ink-strong">
                      {t('booking.details.reminder')}
                    </label>
                  </div>
                </div>
              )}

              <div className="mt-8 flex gap-3">
                {step > 0 && (
                  <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
                    {t('booking.nav.back')}
                  </Button>
                )}
                <Button
                  className="ml-auto"
                  disabled={step === 2 && !detailsValid}
                  onClick={handleNext}
                >
                  {step < 2 ? t('booking.nav.continue') : t('booking.nav.confirm')}
                  <Icon name="arrow-right" size={16} />
                </Button>
              </div>
            </Card>

            <BookingSummary service={service} whenLabel={step > 0 ? whenLabel : null} />
          </div>
        )}
      </div>

      <footer className="border-t border-border-subtle bg-surface-page py-6 text-center">
        <span className="inline-flex items-center gap-2 text-caption text-ink-subtle">
          {t('booking.poweredBy')} <Logo size={18} />
        </span>
      </footer>
    </div>
  )
}
