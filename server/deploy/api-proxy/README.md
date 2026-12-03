# api-proxy: api.klnda.cm in front of Cloud Run

A Cloudflare Worker on the route `api.klnda.cm/*` that forwards every request to the API's Cloud
Run service and returns its answer unchanged.

## Why a Worker

The API runs on Cloud Run in `europe-west3` (Frankfurt), next to the Neon database. Cloud Run's
domain mapping does not exist in that region, and Cloudflare's Host header override, the other way
to point a hostname at `*.run.app`, is an Enterprise feature. The alternatives were moving the API
away from the database (`europe-west1`, domain mapping still in preview) or a Google external load
balancer (about 18 USD a month). The Worker is free up to 100,000 requests a day, then about 5 USD
a month on the Workers Paid plan, and runs at the Cloudflare edge nearest the visitor.

## What it does (`proxy.ts`, tested in `test/deploy/apiProxy.test.ts`)

- Forwards the method, path, query, headers, cookies and body; redirects go back to the browser.
- Sets `x-klnda-origin-auth` from its secret, replacing any value a caller sent. The API refuses
  every request without it, so the public `*.run.app` address alone gets nothing.
- Starts `X-Forwarded-For` from `CF-Connecting-IP`, the address Cloudflare's edge took from the
  connection, and drops any `X-Forwarded-For`, `X-Real-IP` or `Forwarded` the caller wrote.
  `TRUSTED_PROXY_HOPS` on the API is measured against this chain (see below).
- Fails closed: 503 without its configuration, 400 without `CF-Connecting-IP`, 502 when Cloud Run
  cannot be reached.

## Deploying

```sh
cd server/deploy/api-proxy
# Set UPSTREAM_URL in wrangler.toml to the Cloud Run service URL, then:
npx wrangler deploy
npx wrangler secret put ORIGIN_AUTH_SECRET     # the API's value, from stdin, never in a file here
```

The DNS record for `api.klnda.cm` must stay **proxied** (orange cloud) for the route to apply; its
target is never reached while the Worker answers.

After deploying, measure `TRUSTED_PROXY_HOPS` with a request whose source address is known, check
that a forged `X-Forwarded-For` is ignored, and that a direct call to the `run.app` address is
refused with 403.

## The scheduler

`../scheduler` calls the API with the origin secret itself. Point its `API_URL` at the Cloud Run
URL directly: a Worker's request to a hostname that another Worker serves on the same zone is not
guaranteed to go through that Worker.
