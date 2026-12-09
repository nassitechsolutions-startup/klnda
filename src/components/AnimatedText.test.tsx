import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimatedText } from './AnimatedText'

let trigger: (visible: boolean) => void = () => undefined

function stubObserver() {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        trigger = (visible) => callback([{ isIntersecting: visible }])
      }
      observe() {}
      disconnect() {}
    },
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('AnimatedText', () => {
  // The letters are split for the animation; a screen reader must still read one word.
  it('gives assistive technology the whole text once', () => {
    stubObserver()
    render(<AnimatedText text="Mobile Money" />)
    expect(screen.getByText('Mobile Money')).toHaveClass('sr-only')
  })

  it('animates only once the text scrolls into view', () => {
    stubObserver()
    const { container } = render(<AnimatedText text="24 h/24" />)
    const letters = container.querySelector('.animated-text')!
    expect(letters).not.toHaveClass('in')

    act(() => trigger(true))

    expect(letters).toHaveClass('in')
    expect(container.querySelectorAll('.animated-char')).toHaveLength('24 h/24'.length)
  })

  it('shows the text at once when motion is reduced', () => {
    stubObserver()
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    const { container } = render(<AnimatedText text="0 F" />)
    expect(container.querySelector('.animated-text')).toHaveClass('in')
  })
})
