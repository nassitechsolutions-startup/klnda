import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { MaintenancePage } from './MaintenancePage'

function renderPage(props: Parameters<typeof MaintenancePage>[0] = {}) {
  return render(
    <ThemeProvider>
      <MaintenancePage {...props} />
    </ThemeProvider>,
  )
}

describe('MaintenancePage', () => {
  it('shows the badge, title and the admin-authored message', () => {
    renderPage({ message: 'Migration de la base, retour imminent.' })

    expect(screen.getByText('Maintenance en cours')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Nous revenons très vite.' })).toBeInTheDocument()
    expect(screen.getByText('Migration de la base, retour imminent.')).toBeInTheDocument()
  })

  // spec §13.4 gives a default message whose point is the reassurance it carries. An admin who
  // switches maintenance on without writing anything must not leave visitors with a bare title.
  it('falls back to the spec default message when the admin left it empty', () => {
    renderPage({ message: '   ' })

    expect(screen.getByText(/Vos rendez-vous déjà confirmés sont conservés/)).toBeInTheDocument()
  })

  it('shows the return time and the contact address', () => {
    renderPage({ eta: "aujourd'hui 22:00", contactEmail: 'bonjour@klnda.cm' })

    expect(screen.getByText(/Retour prévu aujourd'hui 22:00/)).toBeInTheDocument()
    expect(screen.getByText('bonjour@klnda.cm')).toBeInTheDocument()
  })

  it('drops the meta strip entirely when neither return time nor address is set', () => {
    renderPage({})

    expect(screen.queryByText(/Retour prévu/)).not.toBeInTheDocument()
  })

  // The page is a blocking terminal state (mockup: "aucune nav, aucun formulaire, aucun CTA").
  // A link out would let a visitor wander into an app whose API is down.
  it('offers no navigation, no form and no call to action', () => {
    renderPage({ eta: "aujourd'hui 22:00", contactEmail: 'bonjour@klnda.cm' })

    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
  })

  it('does not show a 404 code or technical reference', () => {
    renderPage({})

    expect(screen.queryByText('404')).not.toBeInTheDocument()
    expect(screen.queryByText(/Référence/)).not.toBeInTheDocument()
  })
})
