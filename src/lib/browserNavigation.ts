/**
 * A full-page navigation to another origin (the API, then Google). Its own module so component
 * tests can replace it: jsdom cannot leave the page, and window.location cannot be stubbed.
 */
export function navigateAway(url: string): void {
  window.location.assign(url)
}
