import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { BookingPage } from './BookingPage'

function renderBookingPage(slug = 'salon-eclat') {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[`/${slug}`]}>
        <Routes>
          <Route path="/:slug" element={<BookingPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('BookingPage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders the business header for a known slug', () => {
    renderBookingPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Salon Éclat' })).toBeInTheDocument()
  })

  it('shows a not-found state for an unknown slug', () => {
    renderBookingPage('does-not-exist')
    expect(screen.getByText("Cette page n'existe pas")).toBeInTheDocument()
  })

  it('walks through service selection, time, and details before confirming', async () => {
    const user = userEvent.setup()
    renderBookingPage()

    await user.click(screen.getByText('Coloration & brushing'))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(screen.getByRole('button', { name: '10:30' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '10:30' }))
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    expect(screen.getByRole('button', { name: /Confirmer la réservation/ })).toBeDisabled()

    await user.type(screen.getByLabelText('Prénom'), 'Léa')
    await user.type(screen.getByLabelText('Nom'), 'Ngo')
    await user.type(screen.getByLabelText('E-mail'), 'lea@exemple.cm')

    const confirmButton = screen.getByRole('button', { name: /Confirmer la réservation/ })
    expect(confirmButton).toBeEnabled()
    await user.click(confirmButton)

    expect(screen.getByText("C'est réservé.")).toBeInTheDocument()
    expect(screen.getByText(/Coloration & brushing/)).toBeInTheDocument()
  })

  it('disables navigating to a past month in the calendar', async () => {
    const user = userEvent.setup()
    renderBookingPage()

    await user.click(screen.getByRole('button', { name: 'Continuer' }))
    expect(screen.getByRole('button', { name: 'Mois précédent' })).toBeDisabled()
  })
})
