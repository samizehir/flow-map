# Live deployment: where it's up to

Status on **2026-12-05**, paused partway through. Pick up at
[Next steps](#next-steps). The general guide is in [README.md](README.md#deploy-it-no-coding-needed);
this file tracks this site's own deployment at **thought-flows.pages.dev**.

## Done

| What | Details |
|---|---|
| Code | All features (plateau layer, shepherd and herd, flow pop-ups, references) are on `main`. Unit tests 52/52, browser acceptance checks 115/115 locally. |
| D1 database | Name `thought-flows`, ID `20e6da71-803d-4553-aa29-56283bce68c3`. Empty: the site creates its tables and loads the samples on first run. |
| Turnstile widget | Name `Thought Flows`, mode Managed, hostname `thought-flows.pages.dev`, site key `0x4AAAAAAGhKLGe3qqnqZBpg`. Its secret key is in the Cloudflare dashboard (Turnstile → the widget → Settings) and can also be read with the API token. |
| `wrangler.toml` | Has the database ID and site key above, on `main` (commit `8284755`). Both are public values. |
| Cloudflare API token | Custom token "Plateau", account-scoped: Cloudflare Pages Edit, D1 Edit, Turnstile Edit, Account Settings Read. Saved as a network secret for `api.cloudflare.com` on the cloud environment **flow-map** (not Default), so Claude sessions on that environment can use it. Revoke it in Cloudflare → My Profile → API Tokens whenever you like. |

## Not done yet

- **No Pages project exists.** A direct-upload project was created and then
  removed (it never had a deployment), because the site has to be built from
  GitHub instead (see "Why GitHub, not wrangler" below).
- No secrets are set anywhere yet. `SIGNING_SECRET` was generated once but
  only ever stored on the removed project. Nothing has been signed with it, so
  make a fresh one.

## Next steps

**You, in the Cloudflare dashboard:**

1. **Workers & Pages → Create → Pages → Connect to Git** (or "Import an existing Git repository").
2. Connect GitHub if asked, and choose **samizehir/flow-map**.
3. Settings:
   - Project name: `thought-flows`
   - Production branch: `main`
   - Framework preset: None
   - Build command: *(empty)*
   - Build output directory: `public`
   - Root directory (Advanced): `flows-site`
4. **Save and Deploy.** The first build may not fully work before the secrets
   are set; that's expected.
5. Project → **Settings → Variables and Secrets** (Production) → add a
   **Secret** `ADMIN_KEY` with a long random password from your password manager.

**Then Claude** (a session on the **flow-map** environment, so it has the token):

6. Set the other two secrets on the project through the API:
   - `TURNSTILE_SECRET`: read from the widget (`GET /accounts/{account}/challenges/widgets/0x4AAAAAAGhKLGe3qqnqZBpg`)
   - `SIGNING_SECRET`: a new random value (48+ bytes), set once and never changed.
     Keep a copy in a password manager: if it ever changes, every author's mark changes.

   Use `PATCH /accounts/{account}/pages/projects/thought-flows` with
   `deployment_configs.production.env_vars` entries of type `secret_text`.
   Adding entries keeps the `ADMIN_KEY` already there. The account ID comes from `GET /accounts`.
7. Start a new production build: `POST /accounts/{account}/pages/projects/thought-flows/deployments`
   (secrets only reach new deployments), and wait for it to finish.
8. Check the live site: the map with samples at `https://thought-flows.pages.dev`,
   `/admin` with the `ADMIN_KEY` (every Setup item ticked), a test submission
   through Turnstile, and the herd link. Look out for Turnstile being blocked by the
   Content-Security-Policy in `public/_headers` (it was only tested with
   Cloudflare's test keys locally).
9. When happy, **Remove sample articles** on `/admin`.

From then on every push to `main` redeploys the site automatically.

## Why GitHub, not wrangler

`wrangler pages deploy` doesn't work from a Claude cloud session. The
session's network proxy puts the saved API token into the `Authorization`
header of every request to `api.cloudflare.com`, and wrangler's file upload
needs that header to carry a short-lived upload ticket instead, so Cloudflare
rejects it (`Authorization failed [code: 8000013]` on `/pages/assets/check-missing`).
Ordinary API calls work fine through the proxy: creating the database and
widget, setting secrets, starting builds. Building from GitHub avoids the upload
entirely, and redeploys on every push to `main` as a bonus.
