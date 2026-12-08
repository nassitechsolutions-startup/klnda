import { useEffect, useMemo, useRef, useState } from 'react'
import { SectionLoading } from '@/components/PageLoading'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '@/components/Icon'
import { FluidHeroBackground } from '@/components/FluidHeroBackground'
import { Logo } from '@/components/Logo'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useSession } from '@/hooks/useSession'
import { useTheme } from '@/hooks/useTheme'
import { ApiRequestError } from '@/lib/api'
import { BookingConfirmation } from './components/BookingConfirmation'
import { BookingSummary } from './components/BookingSummary'
import { MiniCalendar } from './components/MiniCalendar'
import { ServiceCard } from './components/ServiceCard'
import { Stepper } from './components/Stepper'
import { TimeSlots } from './components/TimeSlots'
import { daysInMonth, formatBookingDate } from './lib/calendar'
import * as bookingApi from './lib/bookingApi'
import type { Availability, BusinessProfile, CreatedAppointment } from './lib/bookingApi'
import { timezoneCity } from './lib/timezoneCity'

// A rotating palette for the service-list accent dot — purely decorative, the API doesn't carry
// a color per service (klnda-spec.md's services table has no such column).
const SERVICE_ACCENTS = ['bg-blue-500', 'bg-rose-500', 'bg-coral-500', 'bg-emerald-500', 'bg-amber-500']

export function BookingPage() {
  const { slug = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { theme, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const session = useSession()

  const today = useMemo(() => new Date(), [])

  const [business, setBusiness] = useState<BusinessProfile | null>(null)
  const [businessError, setBusinessError] = useState<'notFound' | 'network' | null>(null)

  const [step, setStep] = useState(0)
  const [serviceId, setServiceId] = useState<string | undefined>(undefined)
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDay, setSelectedDay] = useState(today.getDate())
  const slotsRef = useRef<HTMLDivElement>(null)
  const [time, setTime] = useState<string | undefined>(undefined)

  const [availability, setAvailability] = useState<Availability | null>(null)
  const [availabilityLoading, setAvailabilityLoading] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [bookingError, setBookingError] = useState<string>()
  const [created, setCreated] = useState<CreatedAppointment | null>(null)

  useEffect(() => {
    let cancelled = false
    setBusiness(null)
    setBusinessError(null)
    bookingApi
      .getBusinessProfile(slug)
      .then((profile) => {
        if (cancelled) return
        setBusiness(profile)
        setServiceId(profile.services[0]?.id)
      })
      .catch((err) => {
        if (cancelled) return
        setBusinessError(err instanceof ApiRequestError && err.code === 'NOT_FOUND' ? 'notFound' : 'network')
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  const bookable = business !== null && business.bookable && business.services.length > 0

  useEffect(() => {
    if (!bookable || !serviceId) return
    let cancelled = false
    setAvailabilityLoading(true)
    const from = new Date(month.getFullYear(), month.getMonth(), 1)
    const fromKey = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`
    bookingApi
      .getAvailability(slug, { serviceId, from: fromKey, days: daysInMonth(month.getFullYear(), month.getMonth()) })
      .then((result) => {
        if (cancelled) return
        setAvailability(result)
        setTime(undefined)
      })
      .catch(() => {
        if (cancelled) return
        setAvailability(null)
      })
      .finally(() => {
        if (!cancelled) setAvailabilityLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, serviceId, month, bookable])

  const service = business?.services.find((s) => s.id === serviceId) ?? business?.services[0]
  const selectedDate = new Date(month.getFullYear(), month.getMonth(), selectedDay)
  const isCurrentMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth()

  const dayAvailability = availability?.days[selectedDay - 1]
  // Past days are off from the first render; closed days once the availability has loaded. Waiting
  // for the availability before disabling anything left every past day clickable for as long as the
  // request took, and a quick tap selected a day that could never have a slot.
  const unavailableDays = useMemo(() => {
    const total = daysInMonth(month.getFullYear(), month.getMonth())
    const days: number[] = []
    for (let day = 1; day <= total; day++) {
      const isPast = isCurrentMonth && day < today.getDate()
      const apiDay = availability?.days[day - 1]
      if (isPast || apiDay?.isClosed) days.push(day)
    }
    return days
  }, [availability, month, isCurrentMonth, today])

  const slots = (dayAvailability?.slots ?? []).map((s) => ({ time: s.time, disabled: !s.available }))
  const whenLabel = time ? `${formatBookingDate(selectedDate, i18n.language)} · ${time}` : null

  function handleChangeMonth(delta: 1 | -1) {
    setMonth((current) => {
      const next = new Date(current.getFullYear(), current.getMonth() + delta, 1)
      setSelectedDay(next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth() ? today.getDate() : 1)
      return next
    })
  }

  async function handleBook() {
    if (!service || !dayAvailability || !time) return
    if (session.loading) return
    // The session could not be checked (bad connection): say so and check again, rather than
    // sending someone who may well be signed in to the login page.
    if (session.unreachable) {
      setBookingError(t('nav.unreachableBody'))
      void session.retry?.()
      return
    }
    if (!session.user) {
      navigate('/connexion', { state: { from: location.pathname } })
      return
    }

    setBookingError(undefined)
    setSubmitting(true)
    try {
      const result = await bookingApi.createAppointment({ businessSlug: slug, serviceId: service.id, date: dayAvailability.date, time })
      setCreated(result)
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'ACCOUNT_SUSPENDED') {
        setBookingError(t('booking.errors.accountSuspended'))
      } else if (err instanceof ApiRequestError && err.code === 'SLOT_TAKEN') {
        setBookingError(t('booking.errors.slotTaken'))
        // The grid is now stale — refresh it so the taken slot shows as unavailable.
        setAvailability(null)
        setTime(undefined)
        if (serviceId) {
          const from = new Date(month.getFullYear(), month.getMonth(), 1)
          const fromKey = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`
          bookingApi
            .getAvailability(slug, { serviceId, from: fromKey, days: daysInMonth(month.getFullYear(), month.getMonth()) })
            .then(setAvailability)
            .catch(() => undefined)
        }
      } else {
        setBookingError(t('booking.errors.generic'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleBookAnother() {
    setCreated(null)
    setStep(0)
    setTime(undefined)
  }

  const steps = t('booking.steps', { returnObjects: true }) as string[]

  if (businessError) {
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

  if (!business || !service) {
    return <div className="min-h-screen bg-surface-page" />
  }

  // On a phone the calendar fills the screen and the times sit below it: after a day is picked,
  // bring them into view rather than leaving the person to guess that they must scroll.
  function handleSelectDay(day: number) {
    setSelectedDay(day)
    if (window.matchMedia('(max-width: 639px)').matches) {
      window.requestAnimationFrame(() => slotsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }))
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-page">
      {/* The business's own banner and logo, as uploaded in its profile: this is the page its link
          and its QR open, so it should look like the business, not like klnda. Without a banner,
          the brand background stands in. */}
      {business.bannerUrl && (
        <div className="relative bg-surface-sunken">
          <img src={business.bannerUrl} alt="" className="mx-auto block aspect-[16/5] max-h-80 w-full max-w-240 object-cover lg:rounded-b-2xl" />
        </div>
      )}
      <div className="relative overflow-hidden border-b border-border-subtle">
        {!business.bannerUrl && <FluidHeroBackground />}
        <div className="relative mx-auto flex max-w-240 items-center gap-3.5 px-4 py-6 sm:gap-5 sm:px-6 sm:py-10">
          <Avatar name={business.name} src={business.logoUrl ?? undefined} size={64} className="shrink-0 rounded-full ring-4 ring-surface-page" />
          <div className="min-w-0">
            <h1 className="font-display text-h2 break-words text-ink-strong sm:text-h1">{business.name}</h1>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-ink-muted">
              <span className="flex items-center gap-1.5">
                <Icon name="map-pin" size={15} />
                {business.address}, {business.area}
              </span>
              <span className="flex items-center gap-1.5">
                <Icon name="clock" size={15} />
                {t('booking.localTime', { city: timezoneCity(business.timezone) })}
              </span>
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3 self-start sm:self-center">
            <Badge tone="success" dot className="hidden sm:inline-flex">
              {t('booking.badge')}
            </Badge>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Theme"
              className="grid size-10 shrink-0 place-items-center rounded-md border border-border-subtle bg-surface-card/80 text-ink-muted backdrop-blur-sm transition-colors hover:border-rose-500 hover:text-rose-500"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-240 flex-1 px-3 py-4 pb-16 sm:px-6 sm:py-8">
        {!bookable ? (
          <Card className="mx-auto mt-10 max-w-130 p-12 text-center">
            <p className="text-ink-muted">{t('booking.notBookable')}</p>
          </Card>
        ) : created ? (
          <BookingConfirmation service={service} whenLabel={whenLabel ?? ''} publicRef={created.publicRef} onBookAnother={handleBookAnother} />
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[1fr_320px]">
            <Card className="p-4 sm:p-8">
              <div className="mb-5 sm:mb-6">
                <Stepper step={step} labels={steps} />
              </div>

              {step === 0 && (
                <div role="radiogroup" aria-label={t('booking.service.title')} className="flex flex-col gap-3">
                  <h2 className="mb-2 font-display text-h3 text-ink-strong">{t('booking.service.title')}</h2>
                  {business.services.map((s, index) => (
                    <ServiceCard
                      key={s.id}
                      service={s}
                      selected={s.id === service.id}
                      accentClassName={SERVICE_ACCENTS[index % SERVICE_ACCENTS.length]}
                      onSelect={() => setServiceId(s.id)}
                    />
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
                      onSelectDay={handleSelectDay}
                      onChangeMonth={handleChangeMonth}
                      unavailableDays={unavailableDays}
                      className="border-none bg-surface-sunken shadow-none"
                    />
                    <div ref={slotsRef} className="scroll-mt-4">
                      <div className="mb-3 text-body-sm font-semibold text-ink-strong capitalize">
                        {formatBookingDate(selectedDate, i18n.language)}
                      </div>
                      {availabilityLoading ? (
                        <SectionLoading className="justify-start py-0" />
                      ) : unavailableDays.includes(selectedDay) ? (
                        <div className="text-body-sm text-ink-muted">{t('booking.time.pickDay')}</div>
                      ) : slots.length === 0 ? (
                        <div className="text-body-sm text-ink-muted">{t('booking.time.noSlots')}</div>
                      ) : (
                        <TimeSlots slots={slots} value={time ?? ''} onSelect={setTime} columns={3} />
                      )}
                    </div>
                  </div>
                  {bookingError && (
                    <div className="mt-4 flex items-start gap-2.5 rounded-md border border-status-danger-fg bg-status-danger-bg px-3.5 py-3 text-body-sm text-status-danger-fg">
                      <Icon name="alert-circle" size={17} className="mt-0.5 shrink-0" />
                      <span>{bookingError}</span>
                    </div>
                  )}
                  <p className="mt-4 text-caption text-ink-subtle">{t('booking.disclaimer')}</p>
                </div>
              )}

              {/* On a phone the next step stays in reach of the thumb: the bar sticks to the bottom of
                  the screen instead of waiting below the whole list of services. */}
              <div className="sticky bottom-0 z-10 -mx-4 mt-6 flex gap-3 border-t border-border-subtle bg-surface-card/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:mt-8 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                {step > 0 && (
                  <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
                    {t('booking.nav.back')}
                  </Button>
                )}
                {step === 0 ? (
                  <Button className="ml-auto flex-1 sm:flex-none" onClick={() => setStep(1)}>
                    {t('booking.nav.continue')}
                    <Icon name="arrow-right" size={16} />
                  </Button>
                ) : session.user?.accountSuspended ? (
                  // §9.5 point 2: the block is shown instead of the Réserver button. The API refuses
                  // the request either way; this only spares the client a dead end.
                  <div role="status" className="ml-auto flex max-w-sm items-start gap-2.5 rounded-md border border-border-subtle bg-surface-sunken px-3.5 py-3 text-body-sm text-ink-muted">
                    <Icon name="pause" size={17} className="mt-0.5 shrink-0" />
                    <span>
                      {t('booking.suspended.body')}{' '}
                      <Link to="/mes-rendez-vous" className="font-semibold text-rose-500 hover:underline">
                        {t('booking.suspended.link')}
                      </Link>
                    </span>
                  </div>
                ) : (
                  <Button className="ml-auto flex-1 sm:flex-none" disabled={!time || submitting} onClick={handleBook}>
                    {submitting ? <Icon name="rotate-cw" size={16} className="animate-spin-slow" /> : t('booking.nav.book')}
                  </Button>
                )}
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
