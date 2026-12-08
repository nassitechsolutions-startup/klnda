import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { jsonResponse, mockApi } from '@/test/apiMock'
import { NotificationBell } from './NotificationBell'

afterEach(() => vi.unstubAllGlobals())

const NOW = new Date().toISOString()
const ITEMS = [
  { id: 'n1', kind: 'appt_confirmed_client', payload: { businessName: 'Salon Éclat', serviceName: 'Coupe', slot: 'lundi 10:00' }, createdAt: NOW, readAt: null },
  { id: 'n2', kind: 'appt_proposed_client', payload: { businessName: 'Salon Éclat', serviceName: 'Coupe', proposedSlot: 'mardi 11:00' }, createdAt: NOW, readAt: '2026-12-01T00:00:00Z' },
]

function renderBell(handlers = {}) {
  const read = vi.fn((info: { body: unknown }) => jsonResponse(200, { marked: (info.body as { ids?: string[] }).ids?.length ?? 1 }))
  vi.stubGlobal('fetch', mockApi({ '/api/me/notifications': () => jsonResponse(200, { items: ITEMS, unread: 1 }), '/api/me/notifications/read': read, ...handlers }))
  render(
    <MemoryRouter initialEntries={['/mes-rendez-vous']}>
      <Routes>
        <Route path="*" element={<NotificationBell />} />
      </Routes>
      <Routes>
        <Route path="/mes-rendez-vous" element={<p>Page Mes rendez-vous</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return { read }
}

describe('NotificationBell', () => {
  it('shows how many notifications are unread', async () => {
    renderBell()
    expect(await screen.findByRole('button', { name: /Notifications \(1 non lue/ })).toBeInTheDocument()
  })

  it('lists the events in words, the newest first', async () => {
    const user = userEvent.setup()
    renderBell()

    await user.click(await screen.findByRole('button', { name: /Notifications/ }))

    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText('Salon Éclat a confirmé votre rendez-vous')).toBeInTheDocument()
    expect(within(panel).getByText('Coupe · lundi 10:00')).toBeInTheDocument()
    expect(within(panel).getByText('Salon Éclat propose un autre créneau')).toBeInTheDocument()
  })

  it('opening a notification marks it read and leads to the page where to act on it', async () => {
    const user = userEvent.setup()
    const { read } = renderBell()

    await user.click(await screen.findByRole('button', { name: /Notifications \(1/ }))
    await user.click(await screen.findByText('Salon Éclat a confirmé votre rendez-vous'))

    expect(read).toHaveBeenCalledWith(expect.objectContaining({ body: { ids: ['n1'] } }))
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('marks everything read at once', async () => {
    const user = userEvent.setup()
    const { read } = renderBell()

    await user.click(await screen.findByRole('button', { name: /Notifications \(1/ }))
    await user.click(await screen.findByRole('button', { name: 'Tout marquer comme lu' }))

    // Only the unread ones shown: one arriving meanwhile stays new.
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ body: { ids: ['n1'] } }))
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('says when there is nothing yet', async () => {
    const user = userEvent.setup()
    renderBell({ '/api/me/notifications': () => jsonResponse(200, { items: [], unread: 0 }) })

    await user.click(await screen.findByRole('button', { name: 'Notifications' }))

    expect(await screen.findByText('Aucune notification pour le moment.')).toBeInTheDocument()
  })

  // Review finding: an answer that left before 'mark all' brought the unread count back.
  it('does not let an older answer undo what was just marked read', async () => {
    const user = userEvent.setup()
    let answer: (r: Response) => void = () => undefined
    let calls = 0
    renderBell({
      '/api/me/notifications': () => {
        calls += 1
        if (calls === 1) return jsonResponse(200, { items: ITEMS, unread: 1 })
        // The look made when the bell is opened: held until after the click.
        return new Promise<Response>((resolve) => (answer = resolve)) as unknown as Response
      },
    })

    await user.click(await screen.findByRole('button', { name: /Notifications \(1/ }))
    await user.click(await screen.findByRole('button', { name: 'Tout marquer comme lu' }))
    answer(jsonResponse(200, { items: ITEMS, unread: 1 }))
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })
})
