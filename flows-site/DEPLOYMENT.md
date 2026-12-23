# Live deployment: where it's up to

**Live at <https://thought-flows.pages.dev>** since 2026-12-22. The general
guide is in [README.md](README.md#deploy-it-no-coding-needed); this file tracks
this site's own deployment.

## The official site

**<https://pondering-on-plateaus.pages.dev>**: a blank canvas (no sample pieces)
for the real thing, running this folder's code with its own settings from
[`../official`](../official/README.md).

| What | Details |
|---|---|
| Pages project | `pondering-on-plateaus`, connected to GitHub `samizehir/flow-map`. Builds `main` from root directory `official` with build command `node build.mjs` (copies `public/`, `functions/` and `lib/` from `flows-site`), output `public`. Preview builds are **off**. So every merge into `main` redeploys **both** sites. |
| D1 database | `pondering-on-plateaus`, ID `aa1bf542-c344-4bcd-8105-ea1401ec8893`, in `official/wrangler.toml`. Starts empty: `SEED_SAMPLES = "false"`. |
| Turnstile widget | `Pondering on Plateaus`, Managed, hostname `pondering-on-plateaus.pages.dev`, site key `0x4AAAAAAG9TwUmquuQbZ7ZT`. |
| Secrets (Production) | Its own `ADMIN_KEY`, `SIGNING_SECRET` and `TURNSTILE_SECRET`, set through the API; not the test site's. |
| Workers AI | The same translation as the test site, under `[env.production.ai]` in `official/wrangler.toml`. |

Content never crosses between the two sites. A unit test (`tests/official.test.js`)
checks that `official/wrangler.toml` keeps every setting the test site has, with
its own database, salt and Turnstile key, and that the build copies everything the
server imports. `npm run test:blank` runs browser checks of the blank canvas
against an empty local server (see `tests/blank-canvas.mjs`).

## What's set up (the test site)

| What | Details |
|---|---|
| Pages project | `thought-flows`, connected to GitHub `samizehir/flow-map`. Builds `main` from root directory `flows-site`, output `public`, no build command. **Every push to `main` redeploys.** Preview builds (other branches) are **off**: they would share the live database. |
| D1 database | `thought-flows`, ID `20e6da71-803d-4553-aa29-56283bce68c3`, bound as `DB` through `wrangler.toml`. Tables and the 12 sample pieces were created on first run. |
| Workers AI | Bound as `AI` under `[env.production.ai]` in `wrangler.toml`, for machine translation of pieces (English ↔ Turkish). Free daily allowance; nothing to set up. Settings under `[env.production]` are not inherited from the top of the file, so the D1 binding and `[vars]` are repeated there; a unit test checks the two stay the same. |
| Turnstile widget | `Thought Flows` (the site's old name; renaming it is optional), Managed, hostname `thought-flows.pages.dev`, site key `0x4AAAAAAGhKLGe3qqnqZBpg` (in `wrangler.toml`). |
| Secrets (Production) | `ADMIN_KEY`, `TURNSTILE_SECRET` and `SIGNING_SECRET`, set through the API. `/admin` Setup shows every item ticked. `SIGNING_SECRET` must never change: every author's mark, every shepherd login and the stored passphrases depend on it. To change `ADMIN_KEY`, edit it under the project's Settings → Variables and Secrets, then redeploy. |
| Cloudflare API token | Custom token "Plateau": Cloudflare Pages Edit, D1 Edit, Turnstile Edit, Account Settings Read. Saved as a network secret for `api.cloudflare.com` on the cloud environment **flow-map**, which also allows `thought-flows.pages.dev` so a session can check the live site. Revoke it in Cloudflare → My Profile → API Tokens whenever you like. |

Checked live on 2026-12-22: pages and API respond, privacy headers are served,
the plateau map, shepherd, pop-ups and herd all work in a browser, and herd
linking works against the live database.

## Still to do

1. **Delete the stray Worker `flow-map`** (Workers & Pages → flow-map → Settings →
   Delete). It was created by mistake through the Workers route; it builds the
   repository's root (the separate Leaflet map) and fails on every push to `main`.
   The API token can't delete Workers.
2. **Try a submission** from a phone or laptop at `/submit`, to check the real
   Turnstile check passes. A Claude session can't reach `challenges.cloudflare.com`.
3. On `/admin`, approve the test submission, then **Remove sample articles** when you're ready.
4. When you like, add **themes** under `/admin` → **Map**, then **Edit the map** to
   paint their rivers and place pieces by hand. For a site with painted rivers only,
   untick "the map's own rivers too" there.

After the languages update deploys, open the site and switch to **TR**: the first
visit translates the sample titles (a few seconds), and opening a piece translates
it. If pieces stay in English with "Not translated yet", check the latest
deployment's Functions log for `translation failed`.

The database changes for word counts, the map document and the languages (a `lang` column, the `translations` table) need no action: the
first request after a deploy adds the `words` column and counts the words of
existing pieces, and the map document is created on the first save.

## How it was done (for next time)

- `wrangler pages deploy` doesn't work from a Claude cloud session: the network
  proxy puts the saved token into the `Authorization` header of every request to
  `api.cloudflare.com`, which overwrites wrangler's short-lived upload ticket
  (`Authorization failed [code: 8000013]` on `/pages/assets/check-missing`).
  Building from GitHub avoids uploads entirely.
- Creating a GitHub-connected Pages project through the API needs the Cloudflare
  GitHub app installed first (`8000011` until then). Installing it happened by
  going through the dashboard's Workers create flow; after that,
  `POST /accounts/{account}/pages/projects` with a `source` of type `github` worked.
- Ordinary API calls work fine through the proxy: setting secrets
  (`PATCH /pages/projects/thought-flows` with `deployment_configs.production.env_vars`
  of type `secret_text`; this adds to existing secrets), starting builds
  (`POST /pages/projects/thought-flows/deployments`), and reading build logs
  (`/deployments/{id}/history/logs`).
- Cloudflare's create page leads with **Workers**; this site is a **Pages** project.
