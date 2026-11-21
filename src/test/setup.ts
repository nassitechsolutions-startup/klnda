import '@testing-library/jest-dom/vitest'

// jsdom doesn't implement matchMedia; ThemeProvider reads it for the OS-preference fallback.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })
}

// jsdom implements neither. Radix's positioning (Popover, used by the guided tours) measures with a
// ResizeObserver, and the tours scroll their target into view.
if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {}
}
// jsdom's own scrollTo only logs "not implemented".
window.scrollTo = (() => {}) as typeof window.scrollTo
