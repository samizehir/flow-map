# The official Pondering on Plateaus

https://pondering-on-plateaus.pages.dev — the official site: a blank canvas,
with its own empty database (no sample pieces) and its own admin key.

It runs exactly the code in [`../flows-site`](../flows-site) (the test site,
https://thought-flows.pages.dev): on every deploy, Cloudflare Pages runs
`node build.mjs` here, which copies `public/`, `functions/` and `lib/` from
`flows-site`. Only [`wrangler.toml`](wrangler.toml) is the official site's own:
its database, its Turnstile key, its signature salt, and `SEED_SAMPLES = "false"`.
So a change merged into `main` reaches both sites; content never crosses
between them.

## Cloudflare

- Pages project `pondering-on-plateaus`, connected to this repository:
  production branch `main`, root directory `official`, build command
  `node build.mjs`, output directory `public`; no preview deployments (a
  preview would run unmerged code against the official database).
- D1 database `pondering-on-plateaus`.
- Turnstile widget "Pondering on Plateaus" for `pondering-on-plateaus.pages.dev`.
- Secrets on the Pages project (production): `ADMIN_KEY`, `SIGNING_SECRET`,
  `TURNSTILE_SECRET`. Keep a copy of `SIGNING_SECRET` and never change it:
  every author's mark, their ability to edit, every shepherd login and the
  stored passphrases depend on it.

## Starting the map

1. Open `/admin`, enter the admin key.
2. **Edit the map**: add themes, paint their rivers. With no pieces yet the map
   shows its middle, where the first pieces will settle; pieces tagged with a
   theme settle in its river's valley.
3. **Submit as admin** to publish pieces, then **Move pieces** in the editor to
   place any of them by hand.

## Running it locally

```sh
npm run dev        # copies the code, then serves http://localhost:8789
```

It uses wrangler from `../flows-site` (run `npm install` there once) and its
own empty local database in `official/.wrangler`; set `ADMIN_KEY` and
`SIGNING_SECRET` in `official/.dev.vars` first (see `../flows-site/README.md`).
The `package.json` here also tells wrangler that this folder is a project of
its own: without it, wrangler would look for its settings in the repository's
root and start with no database.
