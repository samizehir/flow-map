# Live deployment: where it's up to

**Live at <https://thought-flows.pages.dev>** since 2026-12-22. The general
guide is in [README.md](README.md#deploy-it-no-coding-needed); this file tracks
this site's own deployment.

## What's set up

| What | Details |
|---|---|
| Pages project | `thought-flows`, connected to GitHub `samizehir/flow-map`. Builds `main` from root directory `flows-site`, output `public`, no build command. **Every push to `main` redeploys.** Preview builds (other branches) are **off**: they would share the live database. |
| D1 database | `thought-flows`, ID `20e6da71-803d-4553-aa29-56283bce68c3`, bound as `DB` through `wrangler.toml`. Tables and the 12 sample pieces were created on first run. |
| Turnstile widget | `Thought Flows`, Managed, hostname `thought-flows.pages.dev`, site key `0x4AAAAAAGhKLGe3qqnqZBpg` (in `wrangler.toml`). |
| Secrets (Production) | `TURNSTILE_SECRET` and `SIGNING_SECRET` set through the API. `SIGNING_SECRET` must never change: every author's mark and herd link depends on it. |
| Cloudflare API token | Custom token "Plateau": Cloudflare Pages Edit, D1 Edit, Turnstile Edit, Account Settings Read. Saved as a network secret for `api.cloudflare.com` on the cloud environment **flow-map**, which also allows `thought-flows.pages.dev` so a session can check the live site. Revoke it in Cloudflare → My Profile → API Tokens whenever you like. |

Checked live on 2026-12-22: pages and API respond, privacy headers are served,
the plateau map, shepherd, pop-ups and herd all work in a browser, and herd
linking works against the live database.

## Still to do

1. **`ADMIN_KEY`**: Cloudflare → Workers & Pages → **thought-flows** → Settings →
   Variables and Secrets (Production) → add a **Secret** `ADMIN_KEY` with a long random
   password. Then start a new deployment (Deployments → latest → Retry, or ask Claude),
   because secrets only reach new deployments.
2. **Delete the stray Worker `flow-map`** (Workers & Pages → flow-map → Settings →
   Delete). It was created by mistake through the Workers route; it builds the
   repository's root (the separate Leaflet map) and fails on every push to `main`.
   The API token can't delete Workers.
3. **Try a submission** from a phone or laptop at `/submit`, to check the real
   Turnstile check passes. A Claude session can't reach `challenges.cloudflare.com`.
4. Open `/admin` with the `ADMIN_KEY`: every Setup item should show a tick. Approve
   the test submission, then **Remove sample articles** when you're ready.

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
