// klnda www-redirect: a Cloudflare Worker on www.klnda.cm/* that sends every request to the same
// path on https://klnda.cm (README.md next to this file).
import { redirectToCanonical } from './redirect.ts'

export default {
  async fetch(request) {
    return redirectToCanonical(request.url)
  },
}
