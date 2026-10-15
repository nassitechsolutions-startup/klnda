import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import type { PublicSettings } from '../../lib/settingsApi'
import { MaintenanceGate } from './MaintenanceGate'

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const SETTINGS: PublicSettings = {
  pricing: { monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 },
  trial: { length: 14, unit: 'days' },
  contact: { phone: '+237699000000', email: 'bonjour@klnda.cm', address: 'Douala, Akwa' },
  platformStatus: 'normal',
  maintenanceMessage: null,
  maintenanceEta: null,
}

function renderGate(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <MaintenanceGate>
          <p>app content</p>
        </MaintenanceGate>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('MaintenanceGate', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, SETTINGS)),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders the app when the platform is in its normal state', async () => {
    renderGate('/')

    expect(await screen.findByText('app content')).toBeInTheDocument()
    expect(screen.queryByText('Maintenance en cours')).not.toBeInTheDocument()
  })

  // Holding first paint behind a network round trip would put a blank screen in front of every
  // visitor on every page load, to serve a state that is rare by definition.
  it('paints the app immediately rather than waiting for the status call', () => {
    renderGate('/')

    expect(screen.getByText('app content')).toBeInTheDocument()
  })

  it('replaces the app with the notice once maintenance is reported', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(200, {
          ...SETTINGS,
          platformStatus: 'maintenance',
          maintenanceMessage: 'Mise à jour des serveurs de réservation.',
          maintenanceEta: "aujourd'hui 22:00",
        }),
      ),
    )
    renderGate('/recherche')

    expect(await screen.findByText('Maintenance en cours')).toBeInTheDocument()
    expect(screen.getByText('Mise à jour des serveurs de réservation.')).toBeInTheDocument()
    expect(screen.getByText('bonjour@klnda.cm')).toBeInTheDocument()
    expect(screen.queryByText('app content')).not.toBeInTheDocument()
  })

  // spec §13.4: the back-office must stay reachable during maintenance, or nobody can turn it
  // back off. This is the one exemption, and it is the whole reason the gate is path-aware.
  it.each(['/admin', '/admin/vue-ensemble', '/admin/changement-mot-de-passe'])('keeps %s reachable during maintenance', async (path) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { ...SETTINGS, platformStatus: 'maintenance' })),
    )
    renderGate(path)

    expect(await screen.findByText('app content')).toBeInTheDocument()
    expect(screen.queryByText('Maintenance en cours')).not.toBeInTheDocument()
  })

  // A path that merely starts with the same letters must not inherit the exemption.
  it('does not exempt a path that only looks like an admin route', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(200, { ...SETTINGS, platformStatus: 'maintenance' })),
    )
    renderGate('/administration-publique')

    expect(await screen.findByText('Maintenance en cours')).toBeInTheDocument()
  })

  // Failing closed would turn any API hiccup into a full outage for every visitor.
  it.each([
    ['a server error', async () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } })],
    ['a network failure', async () => { throw new Error('offline') }],
  ])('fails open on %s and keeps the app rendered', async (_label, impl) => {
    vi.stubGlobal('fetch', vi.fn(impl))
    renderGate('/')

    await waitFor(() => expect(screen.getByText('app content')).toBeInTheDocument())
    expect(screen.queryByText('Maintenance en cours')).not.toBeInTheDocument()
  })

  it('asks the public settings endpoint exactly once per mount', async () => {
    renderGate('/')

    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1))
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain('/api/settings/public')
  })
})
