import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import '../i18n'
import i18n from '../i18n'
import { Marquee } from './Marquee'

function renderStrip() {
  return render(
    <Marquee>
      <a href="/a">Salon A</a>
      <a href="/b">Salon B</a>
    </Marquee>,
  )
}

describe('Marquee', () => {
  // A real scroll container is what lets a phone swipe it with the browser's own momentum.
  it('is a horizontally scrollable strip', async () => {
    await i18n.changeLanguage('fr')
    renderStrip()
    expect(screen.getByTestId('marquee-viewport')).toHaveClass('overflow-x-auto')
  })

  // The duplicate that makes the loop seamless must not be read or tabbed to twice.
  it('exposes each item once', async () => {
    await i18n.changeLanguage('fr')
    renderStrip()
    expect(screen.getAllByRole('link', { name: 'Salon A' })).toHaveLength(1)
  })

  it('steps by most of its width with the arrows', async () => {
    await i18n.changeLanguage('fr')
    const user = userEvent.setup()
    renderStrip()
    const viewport = screen.getByTestId('marquee-viewport')
    Object.defineProperty(viewport, 'clientWidth', { value: 500 })
    const scrollBy = vi.fn()
    viewport.scrollBy = scrollBy as unknown as typeof viewport.scrollBy

    await user.click(screen.getByRole('button', { name: 'Suivant' }))
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 400, behavior: 'smooth' })
    await user.click(screen.getByRole('button', { name: 'Précédent' }))
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -400, behavior: 'smooth' })
  })
})
