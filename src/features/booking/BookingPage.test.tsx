import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { BookingPage } from './BookingPage'

type RouteHandler = (body: unknown) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi(handlers: Record<string, RouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const path = new URL(url).pathname
    const handler = handlers[path]
    if (!handler) throw new Error(`Unhandled request in test: ${path}`)
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined
    return handler(body)
  })
}

const BUSINESS_PROFILE = {
  slug: 'salon-eclat',
  name: 'Salon Éclat',
  about: null,
  address: 'Rue de Bonapriso',
  area: 'Bonapriso',
  city: 'Douala',
  phone: '+237600000000',
  email: 'contact@saloneclat.cm',
  logoUrl: null,
  bannerUrl: null,
  amenities: [],
  timezone: 'Africa/Douala',
  bookable: true,
  category: { slug: 'coiffure', nameFr: 'Coiffure', nameEn: 'Hair', icon: 'scissors' },
  services: [
    { id: 'svc-1', name: 'Diagnostic capillaire', description: 'Échange rapide.', durationMinutes: 30, priceXaf: 0 },
    { id: 'svc-2', name: 'Coloration & brushing', description: 'Application, brushing inclus.', durationMinutes: 45, priceXaf: 15000 },
  ],
}

function availabilityResponse(serviceId: string) {
  const days = Array.from({ length: 31 }, (_, i) => ({
    date: `2026-08-${String(i + 1).padStart(2, '0')}`,
    weekday: 0,
    isClosed: false,
    closureReason: null,
    freeCount: 1,
    slots: [
      { time: '09:00', available: true },
      { time: '09:30', available: false },
      { time: '10:00', available: true },
    ],
  }))
  return { timezone: 'Africa/Douala', service: { id: serviceId, durationMinutes: 30, bufferMinutes: 10 }, bookable: true, days }
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderBookingPage(handlers: Record<string, RouteHandler>, slug = 'salon-eclat') {
  vi.stubGlobal('fetch', mockApi({ '/api/me': () => jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }), ...handlers }))
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[`/${slug}`]}>
          <Routes>
            <Route path="/:slug" element={<BookingPage />} />
            <Route path="/connexion" element={<div>Écran de connexion</div>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('BookingPage', () => {
  it('renders the business header for a known slug', async () => {
    renderBookingPage({
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
    })
    expect(await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })).toBeInTheDocument()
  })

  // Reported: a business's logo and banner, uploaded in its profile, never showed on the page its
  // link and QR open — the initials did.
  it('shows the business’s own banner and logo when it has uploaded them', async () => {
    renderBookingPage({
      '/api/businesses/salon-eclat': () =>
        jsonResponse(200, { ...BUSINESS_PROFILE, logoUrl: 'https://media.klnda.cm/b/logo.jpg', bannerUrl: 'https://media.klnda.cm/b/banner.jpg' }),
    })
    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })

    expect(screen.getByRole('img', { name: 'Salon Éclat' })).toHaveAttribute('src', 'https://media.klnda.cm/b/logo.jpg')
    expect(document.querySelector('img[src="https://media.klnda.cm/b/banner.jpg"]')).not.toBeNull()
  })

  // The IANA zone name means nothing to a client; the city tells them the times are local.
  it('says the times are the business’s local time, not the zone name', async () => {
    renderBookingPage({
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
    })
    expect(await screen.findByText('Heures de Douala')).toBeInTheDocument()
    expect(screen.queryByText('Africa/Douala')).not.toBeInTheDocument()
  })

  // The defect: past days were disabled only once the availability had loaded, so for as long as
  // the request took a quick tap selected a day that could never have a slot.
  it('keeps past days disabled while the availability is still loading', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-21T10:00:00'))
    try {
      const user = userEvent.setup()
      renderBookingPage({
        '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
        '/api/businesses/salon-eclat/availability': () => new Promise<Response>(() => {}) as unknown as Response,
      })

      await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
      await user.click(screen.getByText('Coloration & brushing'))
      await user.click(screen.getByRole('button', { name: 'Continuer' }))

      expect(await screen.findByRole('button', { name: '20' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '1' })).toBeDisabled()
      expect(screen.getByRole('button', { name: '23' })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a not-found state for an unknown slug', async () => {
    renderBookingPage(
      { '/api/businesses/does-not-exist': () => jsonResponse(404, { error: { code: 'NOT_FOUND' } }) },
      'does-not-exist',
    )
    expect(await screen.findByText("Cette page n'existe pas")).toBeInTheDocument()
  })

  it('shows a not-bookable message instead of the wizard when the business cannot take requests', async () => {
    renderBookingPage({
      '/api/businesses/salon-eclat': () => jsonResponse(200, { ...BUSINESS_PROFILE, bookable: false }),
    })
    expect(await screen.findByText("Cette entreprise ne prend pas de réservation pour le moment.")).toBeInTheDocument()
  })

  it('walks through service and slot selection, then redirects to login when submitting without a session', async () => {
    const user = userEvent.setup()
    renderBookingPage({
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
      '/api/businesses/salon-eclat/availability': () => jsonResponse(200, availabilityResponse('svc-2')),
    })

    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
    await user.click(screen.getByText('Coloration & brushing'))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    const bookButton = await screen.findByRole('button', { name: 'Réserver' })
    expect(bookButton).toBeDisabled()

    await user.click(await screen.findByRole('button', { name: '09:00' }))
    expect(bookButton).toBeEnabled()

    await user.click(bookButton)
    expect(await screen.findByText('Écran de connexion')).toBeInTheDocument()
  })

  it('creates the request and shows the confirmation screen for a logged-in client', async () => {
    const user = userEvent.setup()
    renderBookingPage({
      '/api/me': () => jsonResponse(200, { id: 'u1', role: 'client', fullName: 'Aïcha Nkomo', email: 'aicha@klnda.cm', phoneVerifiedAt: '2026-01-01T00:00:00.000Z' }),
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
      '/api/businesses/salon-eclat/availability': () => jsonResponse(200, availabilityResponse('svc-2')),
      '/api/appointments': () =>
        jsonResponse(201, {
          id: 'appt-1',
          publicRef: 'KLN-1000',
          status: 'EN_ATTENTE',
          startsAt: '2026-08-01T08:00:00.000Z',
          endsAt: '2026-08-01T08:30:00.000Z',
          service: { id: 'svc-2', name: 'Coloration & brushing', durationMinutes: 45, priceXaf: 15000 },
          business: { slug: 'salon-eclat', name: 'Salon Éclat' },
        }),
    })

    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
    await waitFor(() => expect(screen.queryByText('Chargement…')).not.toBeInTheDocument())
    await user.click(screen.getByText('Coloration & brushing'))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(await screen.findByRole('button', { name: '09:00' }))
    await user.click(screen.getByRole('button', { name: 'Réserver' }))

    expect(await screen.findByText('Demande envoyée.')).toBeInTheDocument()
    expect(screen.getByText(/KLN-1000/)).toBeInTheDocument()
    // The way on after a booking is the client's own space, where the request now waits.
    expect(screen.getByRole('link', { name: /Voir mes rendez-vous/ })).toHaveAttribute('href', '/mes-rendez-vous')
    // Booking again stays possible and starts over from the services.
    await user.click(screen.getByRole('button', { name: 'Réserver à nouveau' }))
    expect(await screen.findByRole('radiogroup', { name: 'Que réservez-vous ?' })).toBeInTheDocument()
  })

  // §9.5 point 2: the page shows the block instead of the Réserver button.
  it('shows a suspended client the block instead of the Réserver button', async () => {
    const user = userEvent.setup()
    renderBookingPage({
      '/api/me': () =>
        jsonResponse(200, { id: 'u1', role: 'client', fullName: 'Aïcha Nkomo', email: 'aicha@klnda.cm', phoneVerifiedAt: '2026-01-01T00:00:00.000Z', accountSuspended: true }),
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
      '/api/businesses/salon-eclat/availability': () => jsonResponse(200, availabilityResponse('svc-1')),
    })

    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(await screen.findByText(/Votre compte est suspendu/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Voir mes rendez-vous' })).toHaveAttribute('href', '/mes-rendez-vous')
    expect(screen.queryByRole('button', { name: 'Réserver' })).not.toBeInTheDocument()
  })

  // The suspension can start after the page loaded: the API's refusal gets its own message.
  it('explains an ACCOUNT_SUSPENDED refusal rather than showing a generic error', async () => {
    const user = userEvent.setup()
    renderBookingPage({
      '/api/me': () => jsonResponse(200, { id: 'u1', role: 'client', fullName: 'Aïcha Nkomo', email: 'aicha@klnda.cm', phoneVerifiedAt: '2026-01-01T00:00:00.000Z' }),
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
      '/api/businesses/salon-eclat/availability': () => jsonResponse(200, availabilityResponse('svc-1')),
      '/api/appointments': () => jsonResponse(403, { error: { code: 'ACCOUNT_SUSPENDED' } }),
    })

    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
    await waitFor(() => expect(screen.queryByText('Chargement…')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    await user.click(await screen.findByRole('button', { name: '09:00' }))
    await user.click(screen.getByRole('button', { name: 'Réserver' }))

    expect(await screen.findByText('Votre compte est suspendu : vous ne pouvez pas faire de nouvelle demande pour le moment.')).toBeInTheDocument()
  })

  it('disables navigating to a past month in the calendar', async () => {
    const user = userEvent.setup()
    renderBookingPage({
      '/api/businesses/salon-eclat': () => jsonResponse(200, BUSINESS_PROFILE),
      '/api/businesses/salon-eclat/availability': () => jsonResponse(200, availabilityResponse('svc-1')),
    })

    await screen.findByRole('heading', { level: 1, name: 'Salon Éclat' })
    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(await screen.findByRole('button', { name: 'Mois précédent' })).toBeDisabled()
  })
})
