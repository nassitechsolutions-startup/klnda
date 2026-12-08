import { describe, expect, it } from 'vitest'
import { normalizeSocialLink, SOCIAL_NETWORKS } from '../../src/lib/socialLinks.js'

describe('normalizeSocialLink', () => {
  it('stores nothing for an empty value, so the network is hidden', () => {
    expect(normalizeSocialLink('facebook', '')).toEqual({ ok: true, value: null })
    expect(normalizeSocialLink('facebook', '   ')).toEqual({ ok: true, value: null })
    expect(normalizeSocialLink('facebook', null)).toEqual({ ok: true, value: null })
  })

  it('accepts a link to the network itself or one of its subdomains', () => {
    expect(normalizeSocialLink('facebook', ' https://www.facebook.com/klnda ')).toEqual({ ok: true, value: 'https://www.facebook.com/klnda' })
    expect(normalizeSocialLink('whatsapp', 'https://wa.me/237690000000')).toMatchObject({ ok: true })
    expect(normalizeSocialLink('youtube', 'https://youtu.be/abc')).toMatchObject({ ok: true })
    expect(normalizeSocialLink('x', 'https://twitter.com/klnda')).toMatchObject({ ok: true })
  })

  // The footer puts this in an href every visitor clicks.
  it.each([
    ['javascript:alert(1)', 'a script'],
    ['data:text/html,<script>alert(1)</script>', 'a data URL'],
    ['http://facebook.com/klnda', 'plain http'],
    ['https://facebook.com.evil.example/klnda', 'a lookalike domain'],
    ['https://evilfacebook.com/klnda', 'a domain that only ends like the network'],
    ['https://user:pass@facebook.com/klnda', 'embedded credentials'],
    ['facebook.com/klnda', 'no scheme'],
    ['https://l.facebook.com/l.php?u=https://evil.example', "Facebook's redirect host"],
    ['https://www.facebook.com/l.php?u=https://evil.example', "Facebook's redirect page"],
  ])('refuses %s (%s)', (input) => {
    expect(normalizeSocialLink('facebook', input).ok).toBe(false)
  })

  it('refuses a link to another network', () => {
    expect(normalizeSocialLink('instagram', 'https://facebook.com/klnda').ok).toBe(false)
  })

  it('refuses an over-long link', () => {
    expect(normalizeSocialLink('facebook', `https://facebook.com/${'a'.repeat(300)}`).ok).toBe(false)
  })

  // Accented characters are percent-encoded when the link is normalised, and grow.
  it('measures the length once normalised', () => {
    const input = `https://facebook.com/${'é'.repeat(100)}`
    expect(input.length).toBeLessThan(300)
    expect(normalizeSocialLink('facebook', input).ok).toBe(false)
  })

  it.each([
    ['youtube', 'https://www.youtube.com/redirect?q=https://evil.example'],
    ['linkedin', 'https://www.linkedin.com/redir/redirect?url=https://evil.example'],
  ] as const)("refuses %s's redirect page", (network, input) => {
    expect(normalizeSocialLink(network, input).ok).toBe(false)
  })

  it('covers every network', () => {
    expect(SOCIAL_NETWORKS).toEqual(['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'x', 'whatsapp'])
  })
})
