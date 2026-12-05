# Thought Flows

A free, publicly hosted writing site where the home page **is** a network map.
Every article is a circle; every arrow is an idea carried from one piece into
the next (*A → B* means B builds on A). Select a piece to read it: everything
upstream lights up blue, everything downstream orange, and the rest fades.

- **Anyone can submit**, on the site, with no account or email. Pieces wait for your approval.
- **Pseudonymous.** A pen name per piece, plus an optional passphrase that produces a mark (`◆K3F9QX2A`) proving later pieces come from the same author.
- **Authors can edit or withdraw** their own pieces with that passphrase. Edits are approved before they go live.
- **Full text, a link out, or both.** A piece can live here, or be a summary pointing to Substack or a blog.
- **Two ways to see the same map.** The **Plateau** layer (what newcomers see) draws it as a landscape: every piece a green plateau with grazing animals, every flow a footpath along the valleys, every reference a village, rivers down the long valleys and mountains filling the gaps. The **Network** layer draws the same pieces and flows as circles and arrows. A switch in the corner flips between them; each visitor's choice is remembered in their browser.
- **You are the shepherd.** On the plateau map each reader is a shepherd who walks the footpaths towards the piece they are reading, as far as they have scrolled through it. Every piece read to the end adds a sheep, cow or goat to their herd. The herd is kept in the browser and, if the reader links it with a passphrase, follows them to other devices.
- **Reading beside the map.** A piece opens across two thirds of the screen; the third left over keeps the map, following the shepherd. Where the piece's ideas came from and where they went next appear as pop-ups on the map, each pointing the way.
- **References as a quiet sub-layer.** The sources a piece cites (web pages, PDFs, DOIs) appear as small marks beside it, with dotted ties. Hover one to see it and open it; `[1]`-style citations in the text link straight to them. A source cited by several pieces is one shared mark between them.
- **The map arranges itself.** Linked pieces, and pieces that share neighbours and tags, drift together. The layout is the same on every visit and only changes when content does.
- **Private by design.** No IP addresses, user agents, cookies, analytics or third-party fonts. It works in Tor Browser.

It runs entirely on Cloudflare's free tier: Pages (hosting), Pages Functions (API), D1 (database) and Turnstile (spam check).

---

## Deploy it (no coding needed)

> **This site's own deployment is in progress.** The database, Turnstile widget
> and `wrangler.toml` values are done; the Pages project and secrets are not.
> See [DEPLOYMENT.md](DEPLOYMENT.md) for exactly where it's up to and what's next.

You need a GitHub account (you have one: this repository) and a free Cloudflare
account. It takes about 20 minutes. Cloudflare's dashboard changes its wording
now and then; if a button is named slightly differently, look for the closest match.

### 1. Create a Cloudflare account

Go to <https://dash.cloudflare.com/sign-up> and sign up. The free plan is all you need.

### 2. Create the database

1. In the Cloudflare dashboard, open **Storage & Databases → D1 SQL Database**.
2. Click **Create database**. Name it `thought-flows` and click **Create**.
3. On the database page, copy the **Database ID** (a long code like `3f2a…-…`). Keep it handy for step 4.

You don't need to create any tables: the site sets the database up the first
time it runs, and adds 12 clearly-labelled sample articles so the map isn't empty.
(If you'd rather do it by hand, open the database's **Console** tab and paste the
contents of [`schema.sql`](schema.sql).)

### 3. Create the spam check (Turnstile)

1. In the dashboard, open **Turnstile** and click **Add widget**.
2. Name it `Thought Flows`. Under **Hostnames**, add `thought-flows.pages.dev`
   (if you pick a different project name in step 5, use that name instead; you can edit hostnames later).
   While you're testing, also add `localhost`.
3. Widget mode: **Managed**. Click **Create**.
4. You get two keys: a **Site Key** (public) and a **Secret Key** (private). Keep both handy.

### 4. Put the two public values in `wrangler.toml`

1. On GitHub, open [`flows-site/wrangler.toml`](wrangler.toml) and click the **pencil icon** (Edit).
2. Replace `00000000-0000-0000-0000-000000000000` with your **Database ID** from step 2.
3. Replace `1x00000000000000000000AA` with your Turnstile **Site Key** from step 3.
4. Click **Commit changes**.

Nothing secret goes in this file: both values are safe to be public.

### 5. Create the Pages project from this repository

1. In the dashboard, open **Workers & Pages → Create → Pages → Connect to Git**.
2. Connect your GitHub account if asked, and choose this repository.
3. Settings:
   - **Project name:** `thought-flows` (this becomes `thought-flows.pages.dev`)
   - **Production branch:** the branch that holds this folder (for example `main`)
   - **Framework preset:** None
   - **Build command:** leave empty
   - **Build output directory:** `public`
   - **Root directory (advanced):** `flows-site`
4. Click **Save and Deploy**. The first deploy takes a minute or two.

The database link comes from `wrangler.toml`, so you don't add it by hand.

### 6. Add the three secrets

These must be long and random. A password manager's generator is ideal (aim for 32+ characters).

1. In your Pages project, open **Settings → Variables and Secrets** (for **Production**).
2. Add each of these with type **Secret**:

   | Name | Value |
   |---|---|
   | `ADMIN_KEY` | A long random password. This is your key to `/admin` and to publishing instantly. |
   | `TURNSTILE_SECRET` | The Turnstile **Secret Key** from step 3. |
   | `SIGNING_SECRET` | Another long random string. **Set it once and never change it**: every author's mark and their ability to edit depends on it. |

3. Secrets only apply to new deployments, so open **Deployments**, find the latest one and choose **Retry deployment** (or push any commit).

### 7. Check it

1. Open `https://thought-flows.pages.dev`. You should see the map with the sample articles.
2. Open `https://thought-flows.pages.dev/admin` and enter your `ADMIN_KEY`.
   The **Setup** list should show a tick next to every item. Anything marked **!** tells you what's missing.
3. When you're ready, press **Remove sample articles** on the admin page.

That's it. Bookmark `/admin`. To publish your own writing, open **Submit as admin**
from the admin page (or `/submit` in the same tab): with your key in the tab, pieces
go live at once and the map flies to them.

### Later (optional)

- **Custom domain:** Pages project → **Custom domains → Set up a custom domain**. Add the new hostname to your Turnstile widget too. No code changes.
- **Stricter rate limiting:** by default, submission counters live in each server's memory. For shared counters, create a KV namespace (**Storage & Databases → KV**), then uncomment the `[[kv_namespaces]]` block in `wrangler.toml` with its ID, binding name `RATE_LIMIT`.
- **Close submissions** temporarily: set `SUBMISSIONS_OPEN = "false"` in `wrangler.toml`.
- **Rename the site:** change `SITE_NAME` in `wrangler.toml`. The static About page also says "Thought Flows" in `public/about.html`.

---

## Using it

| Who | Where | What |
|---|---|---|
| Readers | `/` | Pan (drag), zoom (wheel, pinch, + / −), fit to screen, search (press `/`), filter by tag or author, click a plateau (or circle) to read. The piece opens on the right two thirds of the screen (a sheet from the bottom on phones). |
| Readers | pop-ups on the map | The pieces this one builds on (blue edge) and the pieces that build on it (orange edge), each with its "how" note and an arrow pointing to it; click one to read it. A line below counts the pieces further up- and downstream and notes loops. |
| Readers | **Herd** button (top bar) | How many animals the reader has. The panel links the herd with a passphrase (12+ characters) so it follows them to other devices, unlinks this device, deletes the copy on the site, or starts a new herd. |
| Readers | `/a/<id>` | A link to one piece; the map opens with it selected. **Copy link** in the reader gives you this. |
| Writers | `/submit` | Title, pen name, optional passphrase, summary, tags, "builds on" / "feeds into" links with optional "how" notes, references (title + https:// address or DOI + optional note), Markdown body with preview, or a link to where the piece lives. |
| Readers | Plateau / Network switch | Bottom right (▲ / ○ on phones). Both layers share positions, search, filters, selection and links. |
| Readers | reference marks | Hover a small square on the map to see the source and who cites it; click to open it in a new tab (on a phone, tap for the card). In a piece, `[1]` links open the reference, and the numbered list at the end has them all. **Filter → Layers** hides the marks. |
| Authors | reader → **Edit or withdraw** | Re-enter the pen name's passphrase to propose an edit (goes to the admin) or withdraw the piece (immediate). |
| You | `/admin` | Approve / reject / edit / delete submissions, apply or discard proposed edits (with a line-by-line diff), unpublish or delete published pieces, remove or reload samples. |
| Everyone | `/about` | Plain statement of what is and isn't collected. |

---

## How it works

```
flows-site/
├── public/                 static site (served as-is; no build step)
│   ├── index.html          the map
│   ├── about.html, admin.html
│   ├── css/site.css        all styles: light + dark, phones, reduced motion
│   ├── js/
│   │   ├── app.js          map page: routing, search, filters, drawer
│   │   ├── map.js          SVG rendering, pan/zoom/pinch/drag, particles, label placement, layer switch
│   │   ├── terrain.js      the plateau layer's landscape as geometry: plateaus, paths, rivers, mountains (unit-tested)
│   │   ├── plateau.js      drawing the landscape: plateaus, animals, villages, bridges, rivers, mountains
│   │   ├── layout.js       force simulation (d3-force) and its parameters
│   │   ├── graph.js        pure graph logic: lineage, similarity, search (unit-tested)
│   │   ├── reader.js       reading panel
│   │   ├── popups.js       prior / onward flows as pop-ups on the map
│   │   ├── shepherd.js     the reader's shepherd: route along the footpaths, walking with scroll, the herd following (unit-tested)
│   │   ├── herd.js         the herd: kept in the browser, optionally linked to the site by passphrase
│   │   ├── form.js         submit / author-edit / admin-edit form
│   │   ├── admin.js        /admin
│   │   ├── api.js          the only module that talks to the backend
│   │   ├── markdown.js     marked + DOMPurify, locked down
│   │   ├── tripcode.js     passphrase → signature key, in the browser
│   │   └── turnstile.js    loads Turnstile only when a form opens
│   ├── vendor/             pinned copies of d3-force, marked, DOMPurify (see VERSIONS.txt)
│   ├── fonts/              Source Serif 4 and IBM Plex Mono, self-hosted
│   └── _headers            CSP and privacy headers
├── functions/api/          Cloudflare Pages Functions (the API)
├── lib/                    server code shared by the functions
├── schema.sql              generated from lib/schema.js
├── wrangler.toml
└── tests/                  unit tests + end-to-end acceptance script
```

### API

| Method & path | Who | Does |
|---|---|---|
| `GET /api/config` | public | Site name, Turnstile site key, signature salt, limits. |
| `GET /api/graph` | public | Published articles (no bodies), the flows between them, and the reference layer: `sources` (id, title, url, kind) and `citations` (article, source, n). Cached 60 s. |
| `GET /api/articles/:id` | public | One published article with its body, the flows it declared and its `references`. |
| `POST /api/articles` | public + Turnstile | New submission → `pending`. With a valid `X-Admin-Key` → `published`, no Turnstile needed. 5/hour per connection. |
| `PATCH /api/articles/:id` | author (passphrase) + Turnstile | Proposes an edit; waits for approval. |
| `DELETE /api/articles/:id` | author (passphrase) + Turnstile | Withdraws the piece. |
| `POST /api/sign` | public | Previews the mark for a signature key (rate-limited). |
| `POST /api/herd` | public | A linked herd: send `{ key, read, at }`, get back everything read on any linked device. 120/hour per connection. |
| `DELETE /api/herd` | public | Deletes a linked herd (`{ key }`). |
| `GET /api/admin/status`, `/pending`, `/articles?status=` | admin | Setup checks, moderation queue, lists. |
| `GET` / `PATCH` / `DELETE /api/admin/:id` | admin | Read, edit (title, pen name, body, summary, link, tags, flows), delete. |
| `POST /api/admin/:id/publish`, `/reject` | admin | Moderation. |
| `POST /api/admin/:id/revision/approve`, `/discard` | admin | Apply or drop an author's proposed edit. |
| `POST` / `DELETE /api/admin/samples` | admin | Load / remove sample articles. |

Every field has a server-side length limit (title 160, pen name 40, summary 300,
body 100 KB, note 200, ≤ 8 tags, ≤ 20 links, ≤ 30 references with titles ≤ 200),
links must point at published articles, self-loops are refused, and cycles are allowed.

### References

Each piece can list up to 30 references: a title, an address and an optional
note. Addresses must be `https://` or a DOI (`10.1038/30918`, `doi:…` or a
doi.org link, all stored as `https://doi.org/…`). Tracking parameters
(`utm_*`, `fbclid`, …) and `#fragments` are dropped, so two pieces citing the same
page share one `sources` row; `citations` records which piece cites which source,
its number `n` and that piece's own title and note. Sources nobody cites any more
are deleted automatically.

On the map, references never affect the layout: they are placed after the
articles settle. A reference cited by one piece fans out beside it, in the widest
empty angle (away from its ties and title); one cited by several sits between
them. Marks are a square for a web page, a folded page for a PDF and a diamond for
a DOI. Below a certain zoom only the selected piece's references stay visible.

References are **links only**: PDFs are not uploaded to or stored on this site.
The sample references point at well-known public pages (Wikipedia, arXiv, DOIs);
they could not be checked from the build sandbox, so click through them once after deploying.

### The layout

Force-directed, as in the brief: repulsion between all nodes (−180), springs
along flows (110 px), weaker springs between similar pieces (170 px, strength ∝ s,
where `s = 0.6·Jaccard(neighbours) + 0.4·Jaccard(tags)`, kept when s > 0.15), a
gentle push so targets sit right of their sources (below them on portrait
screens), plus centering and collision. Start positions are hashed from each id
and the random source is seeded, so the same content always settles into the same
map. The simulation is run to rest before the first paint. When content changes
in an open tab, the new layout is computed from the current one and the map
glides into it. Labels are placed so they don't collide; the ones that don't fit
appear on hover. All parameters are in `public/js/layout.js` (`LAYOUT_DEFAULTS`).

### The look

A cartographer's drafting table rather than an app: warm paper with faint
graph-paper dots that pan and zoom with the map, hairline ink, square corners and
no soft shadows. Source Serif 4 for anything you read (map labels in italic), IBM
Plex Mono for labels and bookkeeping; both are self-hosted. Ties bow gently in
the direction ideas travel. Node marks carry meaning: a **filled dot** starts a
thread (nothing upstream), a **ring** builds on others, a **second ring** marks a
hub (4+ links) and a **dashed ring** stands alone; the key in the corner explains
them. Upstream is blue, downstream orange, and the selected piece gets a
highlighter stroke. Colours and fonts are all CSS variables at the top of
`public/css/site.css`.

### The plateau layer

The same pieces, positions and flows, drawn as an illustrated landscape seen
from above, with mountains, houses and animals drawn side-on like a storybook map.

| On the map | In the landscape |
|---|---|
| a piece | a sprawling plateau of bright grassland with sheep, cows and goats grazing; better-linked pieces get bigger plateaus, never touching a neighbour |
| a flow | a dotted footpath winding along the valley floor from one plateau to the next, with travellers drifting the way ideas flow |
| a reference | a village in the valley at the plateau's foot: a tower marks a PDF, a windmill a DOI, a barn a web page. The more pieces cite it, the bigger it grows (a chapel from three citations up) |
| the long valleys | rivers, running from one edge of the map to the other between the plateaus, never up on one; footpaths cross them on stone arch bridges |
| the gaps | mountain ranges crowding right up to each plateau so it sits nestled among them, thinning out past the edge of the map |

Rivers are found as the cheapest course across the map (the short way) over a
grid where crossing is cheapest in the middle of the valleys, impossible near
a plateau or village, and dearer outside the cluster of plateaus. A second or
third river must find a valley of its own. Mountains come from a ring around
every plateau plus a grid for the wider gaps; each is kept only if its feet
stay off plateaus, footpaths, rivers and villages.

Everything is seeded from ids, so the landscape is the same on every visit.
While the map moves (dragging, a new piece settling in) the plateaus follow at
once and paths, rivers and mountains are regrown when it stops. Selection,
filters and the blue/orange lineage work exactly as in the network. Colours
are CSS variables (`--pl-*` in `public/css/site.css`) with a moonlit night
version; grazing, ripples, windmills and travellers stop with reduced motion.

### The shepherd and the herd

On the plateau layer the reader is a shepherd with a crook. Opening a piece
plans a walk from wherever the shepherd stands to that piece's plateau: the
fewest hops along footpaths (in either direction), or straight across country
if no path connects them. How far the shepherd has got along the walk is how
far the reader has scrolled through the piece, so scrolling back walks them
back. A piece too short to scroll is walked in a second or two. Opening a
reference (a village on the map, or a `[1]` in the text) sends the shepherd
straight to that village. The map follows the shepherd unless the reader takes
hold of it.

Reaching the end of a piece adds one animal to the herd. Each piece always
gives the same kind (sheep, cow or goat, picked from its id), and a piece only
counts once. The herd trails behind the shepherd and gathers round when they
stop; past 24 animals the rest are shown as a count. In the network view
there is no shepherd, but reading still earns animals.

The herd lives in the browser (`localStorage`: the ids read to the end and
where the shepherd stands). **Linking** it is optional: the browser computes
`SHA-256(SITE_SALT + "herd:" + passphrase)` and sends only that; the server
files the herd under `HMAC(SIGNING_SECRET, "herd|" + key)`, merging whatever
each device has read. The same passphrase on another device brings the herd
over. The herd key differs from the signature key, so using one passphrase for
both does not tie a reader's herd to their pieces.

### Signatures

In the browser: `sig_key = SHA-256(SITE_SALT + lower(pen name) + ":" + passphrase)`.
Only `sig_key` is sent, never the passphrase. The server derives the public mark
as the first 8 Crockford-base32 characters of `HMAC-SHA256(SIGNING_SECRET, sig_key)`,
and stores a per-article `HMAC(SIGNING_SECRET, "edit|" + id + "|" + sig_key)` that
lets the same pen name + passphrase edit or withdraw the piece.

**Why a server secret (a change from the brief).** If the mark were computed in
the browser only, the server would have to trust whatever mark it was sent, so
anyone could copy someone else's mark onto their own piece. A public 40-bit mark
could also be brute-forced offline to recover short passphrases. Keying it with a
secret that never leaves Cloudflare fixes both. The passphrase still never leaves
the browser, and the same name + passphrase always gives the same mark.

### Privacy and security

- D1 stores no IP address, user agent or time of day (dates are `YYYY-MM-DD`).
  Rate limiting uses a daily-rotating hash of the IP, held only in memory or KV for an hour.
- A linked herd (the `herds` table) holds only the ids of pieces read to the end,
  where the shepherd stands, and the date of the last change, under a keyed hash
  of the reader's passphrase. Unlinked herds never leave the browser.
- No cookies, analytics or third-party requests on reading pages; fonts and
  libraries are self-hosted. Turnstile loads only when a submit form opens.
- Everything from the API reaches the page through `textContent`, SVG labels included.
  Markdown is rendered with raw HTML escaped, then sanitised by DOMPurify. Only
  `https://` links survive (`rel="noopener nofollow ugc"`); images are not loaded
  (they would leak readers' IPs to other servers).
- Parameterised SQL only. The admin key is compared in constant time; wrong keys are rate-limited.
- A strict Content-Security-Policy via `_headers` (no inline scripts or styles).
- No WebGL: the map is SVG, so it works in Tor Browser at the "Safer" level.

---

## Develop locally

Needs Node 20+.

```sh
cd flows-site
npm install
npm run setup      # creates .dev.vars with local test keys
npm run dev        # http://localhost:8788  (admin key: see .dev.vars)
npm test           # unit tests
```

Locally the site uses Cloudflare's documented Turnstile test keys, which always
pass; if the Turnstile script can't load (offline), the form falls back to the
test token. A real site key never falls back.

End-to-end acceptance checks (everything on the brief's checklist, in a real
browser) need Playwright: `npm i -D playwright && npx playwright install chromium`,
then with `npm run dev` running on a fresh state (`rm -rf .wrangler` first):

```sh
npm run test:e2e
```

Other commands:

| Command | Does |
|---|---|
| `npm run vendor` | Re-copies d3-force, marked, DOMPurify and the fonts from `node_modules` into `public/` after a version bump. |
| `npm run schema` | Regenerates `schema.sql` from `lib/schema.js`. |
| `npm run clear-samples` | Deletes sample articles from the live database (needs `npx wrangler login`). The admin button does the same. |
| `npm run clear-samples:local` | The same, for the local database. |

### Switching backends

All network calls go through `public/js/api.js`. To move off Cloudflare (for
example to GitHub Pages + Supabase), reimplement those functions against the new
backend and keep the rest of the front end as it is.

---

## Notes and choices

- **Edits are moderated.** An author's edit to a published piece is stored as a
  pending revision; the published version stays up until you apply it. Otherwise
  an approved piece could be swapped for spam afterwards.
- **Flows belong to the piece that declared them** (`flows.declared_by`). When an
  author edits their "builds on" / "feeds into" lists, links that other authors
  declared to their piece are left alone.
- **Additions to the brief's schema:** `external_url`, `edit_hash`, `sample`,
  `updated_at`, `flows.declared_by`, and `revisions`, `meta`, `sources` and
  `citations` tables. Schema changes to existing tables are applied automatically
  (see `MIGRATIONS` in `lib/schema.js`).
- **Turnstile and CSP:** the CSP allows `https://challenges.cloudflare.com` for
  scripts and frames. The widget couldn't be loaded from the development sandbox,
  so check the form once after deploying. If the widget looks broken and the
  browser console mentions `style-src`, add `'unsafe-inline'` to `style-src` in
  `public/_headers`.
- **Not built (optional in the brief):** caching positions in `localStorage` (the
  layout is deterministic and takes milliseconds), and community-detection hulls.
