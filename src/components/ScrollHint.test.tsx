import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../i18n'
import { ScrollHint } from './ScrollHint'

describe('ScrollHint', () => {
  it('says to scroll, hidden from assistive tech (the section reads whole)', () => {
    const { container } = render(<ScrollHint visible />)
    const hint = container.firstElementChild!
    expect(hint).toHaveTextContent('Défiler')
    expect(hint).toHaveAttribute('aria-hidden', 'true')
    expect(hint).toHaveClass('opacity-100')
  })

  // It fades away as soon as the visitor scrolls.
  it('fades out once not needed', () => {
    const { container } = render(<ScrollHint visible={false} />)
    expect(container.firstElementChild).toHaveClass('opacity-0')
  })
})
