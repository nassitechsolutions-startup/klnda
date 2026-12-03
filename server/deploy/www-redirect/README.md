# www-redirect: www.klnda.cm → klnda.cm

A Cloudflare Worker on the route `www.klnda.cm/*` that answers every request with a permanent
redirect (301) to the same path and query on `https://klnda.cm`. No configuration, no secret.

`www.klnda.cm` has a proxied `AAAA 100::` DNS record so the route applies; that address is never
reached. A Cloudflare Redirect Rule would do the same without code, but the deployment token has no
right to edit them; a Worker uses the rights it already has, and lives in this repository.

```sh
cd server/deploy/www-redirect
npx wrangler deploy
```

Check: `curl -sI https://www.klnda.cm/salons?x=1` answers 301 with
`location: https://klnda.cm/salons?x=1`.
