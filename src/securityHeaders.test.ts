import { describe, expect, it } from 'vitest'
// Read as text through Vite, so the test needs no Node API in the browser code's type setup.
import headersFile from '../public/_headers?raw'
import html from '../index.html?raw'

// The website's security headers live in public/_headers, which Cloudflare Pages applies to every
// response (ASVS V3). Their effect was checked by serving the production build with them and
// driving every page and journey in a browser; these tests keep the properties that matter from
// being loosened by an edit that nobody notices.

function headersFor(pattern: string): Record<string, string> {
  const lines = headersFile.split(/\r?\n/)
  const start = lines.findIndex((l: string) => l.trim() === pattern)
  expect(start).toBeGreaterThanOrEqual(0)
  const headers: Record<string, string> = {}
  for (const line of lines.slice(start + 1)) {
    if (!/^\s+\S/.test(line)) break
    const i = line.indexOf(':')
    headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim()
  }
  return headers
}

function directives(): Map<string, string[]> {
  const csp = headersFor('/*')['content-security-policy'] ?? ''
  return new Map(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...values]) => [name as string, values]),
  )
}

describe('public/_headers', () => {
  // One origin besides the site, and only that one: Cloudflare Web Analytics, which Cloudflare
  // injects into every page. Still no inline script and no eval.
  it('runs scripts from the site and Cloudflare Web Analytics only: no inline script, no eval', () => {
    expect(directives().get('script-src')).toEqual(["'self'", 'https://static.cloudflareinsights.com'])
    expect(headersFile).not.toContain("'unsafe-eval'")
    expect(directives().get('script-src')).not.toContain("'unsafe-inline'")
  })

  it('connects to the site, the API, the analytics beacon and the klnda Sentry host only', () => {
    expect(directives().get('connect-src')).toEqual([
      "'self'",
      'https://api.klnda.cm',
      'https://cloudflareinsights.com',
      'https://o4512544598196224.ingest.de.sentry.io',
    ])
  })

  it('refuses framing by any site (clickjacking)', () => {
    expect(directives().get('frame-ancestors')).toEqual(["'none'"])
    expect(headersFor('/*')['x-frame-options']).toBe('DENY')
  })

  // The one deliberate relaxation, and it must stay that narrow.
  it('allows inline <style> elements only, never inline style attributes or anything for scripts', () => {
    expect(directives().get('style-src')).toEqual(["'self'"])
    expect(directives().get('style-src-elem')).toEqual(["'self'", "'unsafe-inline'"])
    expect(directives().has('style-src-attr')).toBe(false)
  })

  it('loads fonts from the site only', () => {
    expect(directives().get('font-src')).toEqual(["'self'"])
  })

  it('sets the other protective headers', () => {
    const headers = headersFor('/*')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['permissions-policy']).toContain('camera=()')
    expect(directives().get('object-src')).toEqual(["'none'"])
    expect(directives().get('base-uri')).toEqual(["'self'"])
  })

  // Browsers then refuse plain http to klnda.cm and every subdomain for a year, even when the
  // visitor types the address without https. Same policy as the API (server/src/lib/security.ts).
  it('enforces HTTPS for a year on the site and its subdomains', () => {
    expect(headersFor('/*')['strict-transport-security']).toBe('max-age=31536000; includeSubDomains')
  })
})

describe('index.html', () => {
  // script-src 'self' would block an inline script: there must be none to block.
  it('has no inline script', () => {
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      expect(match[1]).toMatch(/\bsrc=/)
      expect(match[2]?.trim()).toBe('')
    }
  })

  // WCAG 3.1.1: French is the default language of the site.
  it('declares French and the product name', () => {
    expect(html).toMatch(/<html lang="fr">/)
    expect(html).toMatch(/<title>klnda<\/title>/)
  })
})
