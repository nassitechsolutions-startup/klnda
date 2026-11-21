import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import '@/i18n'
import { GuidedTour, type TourStep } from './GuidedTour'

const STEPS: TourStep[] = [
  { id: 'welcome', titleKey: 'guides.pro.welcome.title', bodyKey: 'guides.pro.welcome.body' },
  { id: 'kpis', target: 'kpis', titleKey: 'guides.pro.kpis.title', bodyKey: 'guides.pro.kpis.body' },
  { id: 'nav', target: 'not-on-this-page', titleKey: 'guides.pro.nav.title', bodyKey: 'guides.pro.nav.body' },
  { id: 'agenda', target: 'agenda', titleKey: 'guides.pro.agenda.title', bodyKey: 'guides.pro.agenda.body' },
]

function renderTour(props: { open?: boolean; onFinish?: () => void; onDismiss?: () => void } = {}) {
  const onFinish = props.onFinish ?? vi.fn()
  const onDismiss = props.onDismiss ?? vi.fn()
  render(
    <>
      <div data-tour="kpis">KPIs</div>
      <div data-tour="agenda">Agenda</div>
      <div data-tour="hidden-one" style={{ display: 'none' }}>Hidden</div>
      <GuidedTour steps={STEPS} open={props.open ?? true} onFinish={onFinish} onDismiss={onDismiss} />
    </>,
  )
  return { onFinish, onDismiss }
}

describe('GuidedTour', () => {
  it('shows nothing while closed', () => {
    renderTour({ open: false })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens on the first step, as a dialog named by its title, with the focus on Next', async () => {
    renderTour()

    const dialog = await screen.findByRole('dialog', { name: 'Bienvenue dans votre espace pro' })
    expect(dialog).toHaveAccessibleDescription(/En une minute/)
    expect(screen.getByText('Étape 1 sur 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Suivant' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Précédent' })).not.toBeInTheDocument()
  })

  // A step whose element is not on the page (the side menu on a phone) is left out, not shown
  // pointing at nothing — and the count says so.
  it('leaves out a step whose element is not on the page', async () => {
    const user = userEvent.setup()
    renderTour()
    await screen.findByRole('dialog')

    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(screen.getByRole('dialog', { name: 'Votre activité en un coup d’œil' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(screen.getByRole('dialog', { name: 'Votre agenda' })).toBeInTheDocument()
    expect(screen.getByText('Étape 3 sur 3')).toBeInTheDocument()
  })

  it('goes back, and finishes on the last step', async () => {
    const user = userEvent.setup()
    const { onFinish, onDismiss } = renderTour()
    await screen.findByRole('dialog')

    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    await user.click(screen.getByRole('button', { name: 'Précédent' }))
    expect(screen.getByRole('dialog', { name: 'Bienvenue dans votre espace pro' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    await user.click(screen.getByRole('button', { name: 'Terminer' }))
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('moves with the arrow keys', async () => {
    const user = userEvent.setup()
    renderTour()
    await screen.findByRole('dialog')

    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('dialog', { name: 'Votre activité en un coup d’œil' })).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('dialog', { name: 'Bienvenue dans votre espace pro' })).toBeInTheDocument()
  })

  it('is dismissed by Skip, and by Escape', async () => {
    const user = userEvent.setup()
    const skipped = renderTour()
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'Passer' }))
    expect(skipped.onDismiss).toHaveBeenCalledTimes(1)
    expect(skipped.onFinish).not.toHaveBeenCalled()
  })

  it('is dismissed by Escape', async () => {
    const user = userEvent.setup()
    const { onDismiss, onFinish } = renderTour()
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onFinish).not.toHaveBeenCalled()
  })

  // The page behind stays put while the tour is open: it takes no pointer events, and even a click
  // forced through to it neither closes the tour nor counts as an answer.
  it('blocks the page behind and ignores a click outside the bubble', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const { onDismiss, onFinish } = renderTour()
    await screen.findByRole('dialog')
    expect(document.body).toHaveStyle({ pointerEvents: 'none' })

    await user.click(screen.getByText('KPIs'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onDismiss).not.toHaveBeenCalled()
    expect(onFinish).not.toHaveBeenCalled()
  })
})
