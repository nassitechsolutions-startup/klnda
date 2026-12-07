import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollToFirstError } from './scrollToError'

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function nextFrame() {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)))
}

describe('scrollToFirstError', () => {
  it('brings the first invalid field into view and focuses it', async () => {
    document.body.innerHTML = `
      <input id="ok" />
      <input id="bad" aria-invalid="true" />
      <input id="worse" aria-invalid="true" />`
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll

    scrollToFirstError()
    await nextFrame()

    expect(scroll).toHaveBeenCalledTimes(1)
    expect(document.activeElement?.id).toBe('bad')
  })

  it('scrolls to an error message that is not a field, without moving the focus', async () => {
    document.body.innerHTML = '<button id="b">x</button><div role="alert">Déposez le RCCM</div>'
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    document.getElementById('b')?.focus()

    scrollToFirstError()
    await nextFrame()

    expect(scroll).toHaveBeenCalledOnce()
    expect(document.activeElement?.id).toBe('b')
  })

  it('focuses the field an error message describes', async () => {
    document.body.innerHTML = '<input id="phone" aria-describedby="phone-error" /><span id="phone-error" data-field-error>Numéro invalide</span>'
    Element.prototype.scrollIntoView = vi.fn()

    scrollToFirstError()
    await nextFrame()

    expect(document.activeElement?.id).toBe('phone')
  })

  it('does nothing when there is no error', async () => {
    document.body.innerHTML = '<input />'
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll

    scrollToFirstError()
    await nextFrame()

    expect(scroll).not.toHaveBeenCalled()
  })
})
