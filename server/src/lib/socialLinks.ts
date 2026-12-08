// The platform's social links (platform_settings.social_*, migration 0024): which networks, and
// what a valid link to each looks like.
//
// The footer puts these in an href that every visitor clicks, so a link is accepted only if it is
// https:// and its host is the network's own (or a subdomain of it). That keeps out javascript:
// and data: links, plain http, and a lookalike domain typed or pasted by mistake.

export const SOCIAL_NETWORKS = ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'x', 'whatsapp'] as const
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number]
export type SocialLinks = Record<SocialNetwork, string | null>

const HOSTS: Record<SocialNetwork, readonly string[]> = {
  facebook: ['facebook.com', 'fb.com', 'fb.me'],
  instagram: ['instagram.com'],
  tiktok: ['tiktok.com'],
  linkedin: ['linkedin.com'],
  youtube: ['youtube.com', 'youtu.be'],
  x: ['x.com', 'twitter.com'],
  // A chat link (wa.me/237…) or a channel (whatsapp.com/channel/…).
  whatsapp: ['wa.me', 'whatsapp.com'],
}

export const SOCIAL_LINK_MAX_LENGTH = 300

/**
 * The link to store for `network`: null for an empty value, the cleaned URL for a valid one, and
 * an error message (in English, for the API's validation answer) otherwise.
 */
export function normalizeSocialLink(network: SocialNetwork, input: string | null | undefined): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = (input ?? '').trim()
  if (trimmed === '') return { ok: true, value: null }
  if (trimmed.length > SOCIAL_LINK_MAX_LENGTH) return { ok: false, error: `${network}: at most ${SOCIAL_LINK_MAX_LENGTH} characters` }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return { ok: false, error: `${network}: not a link` }
  }
  if (url.protocol !== 'https:') return { ok: false, error: `${network}: must start with https://` }
  if (url.username || url.password) return { ok: false, error: `${network}: must not contain credentials` }
  const host = url.hostname.toLowerCase()
  const allowed = HOSTS[network].some((domain) => host === domain || host.endsWith(`.${domain}`))
  if (!allowed) return { ok: false, error: `${network}: must be a ${HOSTS[network].join(' or ')} link` }
  // Each network also runs an open redirect that forwards to any site: a link through it would
  // pass the domain check and send every visitor elsewhere.
  if (isRedirector(host, url.pathname)) return { ok: false, error: `${network}: must not be a redirect link` }
  const value = url.toString()
  // Measured again once normalised: non-ASCII characters are percent-encoded and grow.
  if (value.length > SOCIAL_LINK_MAX_LENGTH) return { ok: false, error: `${network}: at most ${SOCIAL_LINK_MAX_LENGTH} characters` }
  return { ok: true, value }
}

/** The networks' own link-forwarding pages (Facebook's l.php, YouTube's and LinkedIn's /redirect). */
const REDIRECT_HOSTS = ['l.facebook.com', 'lm.facebook.com', 'l.instagram.com', 'out.reddit.com', 't.co']
const REDIRECT_PATHS = [/^\/l\.php/i, /^\/redirect/i, /^\/redir\//i, /^\/link\//i]

function isRedirector(host: string, path: string): boolean {
  return REDIRECT_HOSTS.includes(host) || REDIRECT_PATHS.some((pattern) => pattern.test(path))
}

/** The column holding each network's link. */
export function socialColumn(network: SocialNetwork): string {
  return `social_${network}`
}
