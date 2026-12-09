import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../i18n'
import { getBusinessesData } from '../data'
import { ArgumentStory, Arguments } from './Arguments'

const { args } = getBusinessesData('fr')

function setMedia(matching: (query: string) => boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: matching(query), media: query, addEventListener() {}, removeEventListener() {} }))
}

beforeEach(async () => {
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ArgumentStory', () => {
  it('marks the chapter the scroll has reached', () => {
    const { rerender } = render(<ArgumentStory args={args} progress={0.1} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Gestion du planning')

    rerender(<ArgumentStory args={args} progress={0.5} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Moins de no-shows')

    rerender(<ArgumentStory args={args} progress={0.95} />)
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Plus de visibilité')
  })

  // Every argument stays readable in the page, whatever the scroll: the stack only moves them.
  it('keeps all three arguments in the page', () => {
    render(<ArgumentStory args={args} progress={0} />)
    for (const argument of args) {
      expect(screen.getByRole('heading', { level: 3, name: argument.title })).toBeInTheDocument()
      for (const point of argument.points) expect(screen.getByText(point)).toBeInTheDocument()
    }
  })

  it('shows the scroll hint only at the start', () => {
    const { container, rerender } = render(<ArgumentStory args={args} progress={0} />)
    expect(container.querySelector('.scroll-hint-dot')?.closest('span[aria-hidden]')).toHaveClass('opacity-100')
    rerender(<ArgumentStory args={args} progress={0.4} />)
    expect(container.querySelector('.scroll-hint-dot')?.closest('span[aria-hidden]')).toHaveClass('opacity-0')
  })
})

describe('Arguments', () => {
  it('pins the stack when motion is allowed', () => {
    setMedia(() => false)
    const { container } = render(<Arguments args={args} />)
    expect(container.querySelector('.sticky')).not.toBeNull()
  })

  it('shows the still cards side by side when motion is reduced', () => {
    setMedia((query) => query.includes('reduce'))
    const { container } = render(<Arguments args={args} />)
    expect(container.querySelector('.sticky')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3)
  })
})
