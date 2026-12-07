/**
 * Brings the first visible error on the page into view and moves the focus to its field.
 *
 * On a phone an error under a field the person has scrolled past is invisible: the button they
 * pressed seems to do nothing. Called after the render that shows the errors.
 */
export function scrollToFirstError(root: ParentNode = document): void {
  window.requestAnimationFrame(() => {
    const target = root.querySelector<HTMLElement>('[aria-invalid="true"], [data-field-error], [role="alert"]')
    if (!target) return
    target.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    const field = target.matches('input, select, textarea') ? target : null
    field?.focus({ preventScroll: true })
  })
}
