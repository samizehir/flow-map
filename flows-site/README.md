# Pondering on Plateaus

*Yaylalarda Düşünceler* in Turkish.

A free, publicly hosted writing site where the home page **is** a network map.
Every article is a circle; every arrow is an idea carried from one piece into
the next (*A → B* means B critiques, comments on or builds on A; a plain line
joins related ideas). Select a piece to read it: everything upstream lights up
blue, everything downstream orange, related ideas green, and the rest fades.

- **Anyone can submit**, on the site, with no email. Pieces wait for your approval.
- **Pseudonymous.** A pen name per piece, or a **shepherd**: a username plus passphrase that signs pieces with a mark (`◆K3F9QX2A`) proving they come from the same author.
- **Authors can edit or withdraw** their own pieces with that passphrase, or while logged in as their shepherd. Edits are approved before they go live. Passphrases are stored encrypted and you, the admin, can read them (to help people who lose theirs); the About page says so.
- **Four kinds of connection.** A piece can be a *critique* of another, a *comment* on it, *build on* it (all three drawn with an arrow from the earlier piece), or share *related ideas* (a line, no arrow). Critiques sit closest to their piece on the map, related ideas furthest away.
- **Full text, a link out, or both.** A piece can live here, or be a summary pointing to Substack or a blog.
- **Two ways to see the same map.** The **Plateau** layer (what newcomers see) draws it as a landscape: every piece a green plateau with grazing animals, every flow a footpath along the valleys, every reference a village, rivers down the long valleys and mountains filling the gaps. A plateau's size follows the length of its piece (its word count). The **Network** layer draws the same pieces and flows as circles and arrows. A switch in the corner flips between them; each visitor's choice is remembered in their browser.
- **You are the shepherd.** On the plateau map each reader is a shepherd who walks the footpaths towards the piece they are reading, as far as they have scrolled through it; the same shepherd walks down the article's scroll rail towards a "+1" at the bottom. Every piece read to the end at a reading pace (under 333 words a minute) adds a sheep, cow or goat to their herd, and the counter on the map lights up with "+1". The shepherd panel (top right, showing the username once logged in) shows the herd as each kind of animal "×n" and dresses the shepherd (hat and colours). The herd is kept in the browser; readers who create a shepherd (username + passphrase) can log in on any device and bring their herd and outfit with them.
- **Reading beside the map.** A piece opens across two thirds of the screen; the third left over keeps the map, following the shepherd. After the piece and its references, **Flow on** lists the pieces connected to it, both ways, in order: critiques, comments, building on, related ideas.
- **References as a quiet sub-layer.** The sources a piece cites (web pages, PDFs, DOIs) appear as small marks beside it, with dotted ties. Hover one to see it and open it; `[1]`-style citations in the text link straight to them. A source cited by several pieces is one shared mark between them.
- **The map arranges itself, and you can arrange it.** Linked pieces, and pieces that share neighbours and tags, drift together. The layout is the same on every visit and only changes when content does. Only you, the admin, can move pieces by hand (in the **map editor**); pieces you place stay put for everyone.
- **Themes and their rivers.** You keep a list of themes; writers can pick them as tags. In the map editor you paint a river for a theme, named after it, and pieces with that theme settle in its valley. The map's own rivers can stay or be switched off.
- **Two looks.** Classic, or 8-bit pixel art; a switch in the top bar flips between them and remembers the choice.
- **What you've read fades.** On a reader's map, the names of pieces they have read to the end fade (the plateaus keep their colour), so what's left to read stands out.
- **English and Turkish.** An **EN / TR** switch at the top right turns every word on the page into the other language (titles, buttons, the key, the shepherd panel, the form, the About page) and is remembered in the browser. Writers say which language a piece is written in; readers of the other language get it **machine-translated** (title, summary, body, tags, notes) by Cloudflare Workers AI, with a button to show the original. Every piece says which language it was first published in, after its tags.
- **Day and night by the reader's clock.** Day 07:00–19:00, night otherwise, on the reader's device; the Night/Day button switches until the next change.
- **Private by design.** No IP addresses, user agents, cookies, analytics or third-party fonts. It works in Tor Browser.

It runs entirely on Cloudflare's free tier: Pages (hosting), Pages Functions (API), D1 (database), Turnstile (spam check) and Workers AI (translation).

**Two sites, one code.** This folder is the test site (<https://thought-flows.pages.dev>,
with sample pieces). The official site (<https://pondering-on-plateaus.pages.dev>)
starts as a blank canvas, with its own database, admin key and settings; it runs
this same code, copied in on every deploy. See [`../official/README.md`](../official/README.md).

---

## Deploy it (no coding needed)

> **This site is live at <https://thought-flows.pages.dev>**, deployed from `main`.
> See [DEPLOYMENT.md](DEPLOYMENT.md) for how it's set up and the few steps left.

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
2. Name it after your site (for example `Pondering on Plateaus`). Under **Hostnames**, add `thought-flows.pages.dev`
   (if you pick a different project name in step 5, use that name instead; you can edit hostnames later).
   While you're testing, also add `localhost`.
3. Widget mode: **Managed**. Click **Create**.
4. You get two keys: a **Site Key** (public) and a **Secret Key** (private). Keep both handy.

### 4. Put the two public values in `wrangler.toml`

1. On GitHub, open [`flows-site/wrangler.toml`](wrangler.toml) and click the **pencil icon** (Edit).
2. Replace `00000000-0000-0000-0000-000000000000` with your **Database ID** from step 2.
3. Replace `1x00000000000000000000AA` with your Turnstile **Site Key** from step 3.
4. Do the same in the `[env.production]` part further down (it repeats them for the live site).
5. Click **Commit changes**.

Nothing secret goes in this file: both values are safe to be public.
The `[env.production.ai]` block there turns on Workers AI for the live site, which
translates pieces between English and Turkish: there is nothing to set up, it is
part of every Cloudflare account (with a free daily allowance).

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
   | `SIGNING_SECRET` | Another long random string. **Set it once and never change it**: every author's mark, their ability to edit, every shepherd login and the stored passphrases depend on it. |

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
- **Rename the site:** change `SITE_NAME` in both `[vars]` blocks of `wrangler.toml`. The pages also carry the name in their `<title>` and top bar (`public/index.html`, `about.html`, `admin.html` and the `8bit/` copies), and the Turkish name is in `public/js/i18n-tr.js` (`'Pondering on Plateaus': 'Yaylalarda Düşünceler'`).
- **No translation:** delete the `[env.production.ai]` block. Pieces then show as written, with a note saying they aren't translated; the interface still switches language.

---

## Using it

| Who | Where | What |
|---|---|---|
| Readers | `/` | Pan (drag, also over a piece), zoom (wheel, pinch, + / −), fit to screen, search (press `/`), filter by tag or author, click a plateau (or circle) to read. The piece opens on the right two thirds of the screen (a sheet from the bottom on phones). **Key** (bottom left) opens the legend; it starts closed. The names of pieces you have read to the end fade. **Night / Day** switches the colours until the clock next changes them (day is 07:00–19:00 on the reader's device). |
| Readers | **Flow on** (end of a piece) | The pieces connected to this one, grouped Critique, Comment, Builds on, Related ideas. In each group, pieces responding to this one come before the ones it responds to; each says which way (↳ / ↰), who wrote it and the "how" note. Click one to read it. |
| Readers | scroll rail (right of a piece) | The reader's shepherd walks down it as they scroll; drag it or click it to jump. The "+1" and animal at the bottom light up on reaching the end, as the map's counter shows "+1". Faster than 333 words a minute, the animal blinks and waits until enough reading time has passed. |
| Readers | **shepherd panel** (top right of the map) | The username once logged in, and the herd count. Opens to show the herd by kind (each animal "×n"), create a shepherd (username + passphrase, 8+ characters) or log in on another device, choose the hat (straw, felt, flat cap, woolly, none) and the hat, tunic and cloak colours, log out, delete the shepherd, or start a new herd. |
| Readers | **EN / TR** (top right) | Switches the whole page between English and Turkish, remembered in the browser (`localStorage` `tf-lang`; a link can carry `?lang=tr`). Pieces in the other language arrive machine-translated: the line under the tags says "Originally published in English. · Machine translation. Show the original", and the button swaps in the original text (title, summary, body, notes) and back. The first Turkish visit after a new piece is published may show some titles in English for a few seconds while they are translated; the map fills them in. |
| Readers | `/a/<id>` | A link to one piece; the map opens with it selected. **Copy link** in the reader gives you this. |
| Writers | `/submit` | Title, **Written in** (English or Turkish; starts at the language the page is in), pen name, optional passphrase (or "Signing as …" when logged in), summary, tags, **Connections** ("Add +": a type of connection and a piece found with the map's search, plus an optional "how" note), references (title + https:// address or DOI + optional note), Markdown body with preview, or a link to where the piece lives. The site's **themes** appear as buttons under the tags: pressing one adds it as a tag (or takes it off). |
| Readers | Plateau / Network switch | Bottom right (▲ / ○ on phones). Both layers share positions, search, filters, selection and links. |
| Readers | reference marks | Hover a small square on the map to see the source and who cites it; click to open it in a new tab (on a phone, tap for the card). In a piece, `[1]` links open the reference, and the numbered list at the end has them all. **Filter → Layers** hides the marks. |
| Authors | reader → **Edit or withdraw** | Logged in as the shepherd who signed the piece, nothing to enter; otherwise the pen name's passphrase. Proposes an edit (goes to the admin) or withdraws the piece (immediate). |
| You | `/admin` | Approve / reject / edit / delete submissions, apply or discard proposed edits (with a line-by-line diff), unpublish or delete published pieces, remove or reload samples. **Map**: add, rename (the tag is renamed on every piece) and remove themes, switch the map's own rivers on or off, and open the **map editor**. **Shepherds** lists every account with its pieces and herd, shows a passphrase on request, and deletes accounts. |
| You | `/?edit`, from **Edit the map** on `/admin` | The **map editor**, in the tab where you entered the admin key. There is one map: classic and 8-bit draw the same pieces, positions, rivers and themes, so the editor opens in the look you use and the **8-bit / Classic** button switches looks while editing, taking unsaved changes along (kept in the tab until you save or discard them). **Move pieces**: drag a piece to place it; double-click a placed piece to release it to the layout; **Pin all where they are** / **Release all**. **Paint a river**: choose a theme (or add one) and drag across the map; painting again replaces that theme's river. **Erase a river**: click a painted river. **The map's own rivers too** keeps or drops the automatic ones. Nothing changes for readers until **Save**. On a blank map (no pieces yet) the editor shows the middle of the map, where the first pieces will settle, and draws the rivers you paint there, so the land can be laid out before anything is published. Opening the editor frames every piece beside its panel. |
| Everyone | `/about` | Plain statement of what is and isn't collected. |
| Everyone | `/8bit/` | **The 8-bit look**: the same pieces, shepherds and API, drawn as pixel art (NES-style palette, Press Start 2P and VT323 pixel fonts, IBM Plex Mono for reading). Pieces at `/8bit/a/<id>`, the form at `/8bit/submit`, About at `/8bit/about`. **8-bit** / **Classic** in the top bar (next to Night / Day) switches looks on the same page and is remembered in the browser: after choosing 8-bit, classic addresses (including shared `/a/<id>` links) open in 8-bit (`public/js/look.js`, `localStorage` `tf-look`). |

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
│   │   ├── map.js          SVG rendering, pan/zoom/pinch, editor gestures, particles, label placement, layer switch
│   │   ├── editor.js       the admin's map editor (/?edit): place pieces, paint and erase rivers, save
│   │   ├── words.js        word counts (shared with the server)
│   │   ├── theme.js        day / night by the device's clock, with a switch until the next change
│   │   ├── look.js         the classic / 8-bit switch, remembered in the browser
│   │   ├── lang.js         the English / Turkish switch, remembered in the browser (sets <html lang> first)
│   │   ├── i18n.js         t(): the site's own words in the page's language; dates; translatePage() for static HTML
│   │   ├── i18n-tr.js      the Turkish for every interface string (a unit test checks none is missing)
│   │   ├── page.js         the About pages' header in the page's language
│   │   ├── terrain.js      the plateau layer's landscape as geometry: plateaus, paths, rivers, mountains (unit-tested)
│   │   ├── plateau.js      drawing the landscape: plateaus, animals, villages, bridges, rivers, mountains
│   │   ├── layout.js       force simulation (d3-force) and its parameters
│   │   ├── graph.js        pure graph logic: lineage, related ideas, Flow on order, similarity, search (unit-tested)
│   │   ├── connections.js  the four kinds of connection, their labels and order (shared with the server)
│   │   ├── reader.js       reading panel and its Flow on list
│   │   ├── rail.js         the scroll rail beside a piece: the shepherd and the "+1"
│   │   ├── shepherd.js     the reader's shepherd: route along the footpaths, walking with scroll, the herd following, the outfit (unit-tested)
│   │   ├── outfit.js       hats and colours a shepherd can wear (shared with the server)
│   │   ├── herd.js         the herd in the browser, and logging in to a shepherd account
│   │   ├── shepherd-panel.js the panel at the top right: herd count, log in, outfit
│   │   ├── form.js         submit / author-edit / admin-edit form
│   │   ├── admin.js        /admin
│   │   ├── api.js          the only module that talks to the backend
│   │   ├── markdown.js     marked + DOMPurify, locked down
│   │   ├── tripcode.js     pen name + passphrase → signature key, in the browser
│   │   └── turnstile.js    loads Turnstile only when a form opens
│   ├── vendor/             pinned copies of d3-force, marked, DOMPurify (see VERSIONS.txt)
│   ├── fonts/              Source Serif 4 and IBM Plex Mono, self-hosted
│   └── _headers            CSP and privacy headers
├── functions/api/          Cloudflare Pages Functions (the API)
├── lib/                    server code shared by the functions (translate.js: machine translation and its cache)
├── schema.sql              generated from lib/schema.js
├── wrangler.toml
└── tests/                  unit tests + end-to-end acceptance script
```

### API

| Method & path | Who | Does |
|---|---|---|
| `GET /api/config` | public | Site name, Turnstile site key, signature salt, limits, `languages` and whether `translation` is available. |
| `GET /api/graph` | public | Published articles (no bodies, with their `words`), the flows between them, the reference layer: `sources` (id, title, url, kind) and `citations` (article, source, n), and the admin's `map` (themes, painted rivers, placed pieces, `autoRivers`). Cached 60 s. With `?lang=en` or `?lang=tr`: titles, summaries and notes of pieces written in the other language are translated (originals in `original_title`, `original_summary`, `original_note`), and `labels: { tags, themes }` gives display names for tags and themes (their stored names stay, as the map groups by them). It waits up to 9 s for new translations; any still being made finish in the background and `translation.pending` counts them, so the page asks again. |
| `GET /api/articles/:id` | public | One published article with its body, its `lang`, the flows it declared and its `references`. With `?lang=`, a piece in the other language comes translated (`translated: true`, `tag_labels`, the text as written under `original`). |
| `POST /api/articles` | public + Turnstile | New submission → `pending`. With a valid `X-Admin-Key` → `published`, no Turnstile needed. 5/hour per connection. |
| `PATCH /api/articles/:id` | author (passphrase) + Turnstile | Proposes an edit; waits for approval. |
| `DELETE /api/articles/:id` | author (passphrase) + Turnstile | Withdraws the piece. |
| `POST /api/sign` | public | Previews the mark for a signature key (rate-limited). |
| `POST /api/account/register` | public | Creates a shepherd: `{ username, passphrase, read?, at?, outfit? }`. 10/hour per connection. |
| `POST /api/account/login` | public | `{ username, passphrase, read?, at? }` → the shepherd, its herd (merged with what this device has read), outfit and a `key` for later calls. 30/hour. |
| `POST /api/account/sync` | shepherd (`username` + `key`) | Merges `read`, replaces `at` and `outfit`; returns the herd. 240/hour. |
| `DELETE /api/account` | shepherd (`username` + `key`) | Deletes the shepherd; their pieces stay up, unlinked. |
| `GET /api/admin/accounts`, `DELETE /api/admin/accounts/:name` | admin | Every shepherd with their passphrase, pieces and herd size; delete one. |
| `GET /api/admin/status`, `/pending`, `/articles?status=` | admin | Setup checks, moderation queue, lists. |
| `GET` / `PATCH` / `DELETE /api/admin/:id` | admin | Read (with the signing shepherd and their passphrase), edit (title, pen name, body, summary, link, tags, connections), delete. |
| `POST /api/admin/:id/publish`, `/reject` | admin | Moderation. |
| `POST /api/admin/:id/revision/approve`, `/discard` | admin | Apply or drop an author's proposed edit. |
| `POST` / `DELETE /api/admin/samples` | admin | Load / remove sample articles. |
| `GET` / `PUT /api/admin/map` | admin | The map document (`{ rev, autoRivers, themes: [{id, name}], rivers: [{id, theme, points}], positions: {id: [x, y]} }`). A `PUT` must carry the `rev` it was loaded at (409 otherwise); theme names follow the tag rules; one river per theme, 2–400 points; renaming a theme renames that tag on every piece. |

Every field has a server-side length limit (title 160, pen name 40, summary 300,
body 100 KB, note 200, ≤ 8 tags, ≤ 20 connections, ≤ 30 references with titles ≤ 200),
connections must point at published articles and have a known type
(`critique`, `comment`, `builds_on`, `related`), self-loops are refused, and cycles are allowed.

### Connections

Every connection is stored as a row in `flows` with a `kind`, running from the
other piece (`source_id`) to the new one (`target_id`), declared by the new one.
Critique, comment and builds on are directed: an arrow from the earlier piece,
travellers on the footpath, and part of the blue/orange lineage. Related ideas
are not: a plain line (a quiet footpath on the plateau map), green when
selected, counted once per pair, and left out of the lineage. In the layout each
kind has its own spring length (critique 62, comment 84, builds on 110,
related 140), so critiques hug the piece they critique and related ideas sit
furthest out. Links declared before connections existed count as builds on;
old "feeds into" links stay on the map but can no longer be made.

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
| a piece | a sprawling plateau of bright grassland with sheep, cows and goats grazing; longer pieces get bigger plateaus (radius grows with the square root of the word count, between about 14 and 110 units), never touching a neighbour |
| a flow | a dotted footpath winding along the valley floor from one plateau to the next, with travellers drifting the way ideas flow |
| a reference | a village in the valley at the plateau's foot: a tower marks a PDF, a windmill a DOI, a barn a web page. The more pieces cite it, the bigger it grows (a chapel from three citations up) |
| the long valleys | rivers, running from one edge of the map to the other between the plateaus, never up on one; footpaths cross them on stone arch bridges |
| a theme | a river the admin painted, its name lettered along the water, with the pieces tagged with that theme settled along its banks |
| the gaps | mountain ranges crowding right up to each plateau so it sits nestled among them, thinning out past the edge of the map |

Rivers are found as the cheapest course across the map (the short way) over a
grid where crossing is cheapest in the middle of the valleys, impossible near
a plateau or village, and dearer outside the cluster of plateaus. A second or
third river must find a valley of its own. Mountains come from a ring around
every plateau plus a grid for the wider gaps; each is kept only if its feet
stay off plateaus, footpaths, rivers and villages.

Word counts are worked out the same way on the server (stored in
`articles.words`) and in the reader (`public/js/words.js`): link text counts,
`[1]` marks and Markdown don't, a bare URL is one word, and each CJK character
is one word. The layout keeps room around every piece for the plateau its
length asks for.

**The admin's map.** Themes, painted rivers, pieces placed by hand and the
"map's own rivers" switch are one JSON document in the `meta` table (see
`lib/mapdoc.js`), sent to readers with `/api/graph` and saved by the admin
through `PUT /api/admin/map`. Each save names the revision it started from, so
two admin tabs can't overwrite each other. Placed pieces are fixed in the
layout (d3's `fx`/`fy`); a force in `public/js/layout.js` draws every other
piece with a theme to sit beside its river (not on it) and keeps all pieces off
the water. Painted strokes are stored in layout coordinates, simplified, and
smoothed into a river when drawn (`paintedRiver` in `public/js/terrain.js`).
For a site where only painted rivers should appear, untick "the map's own
rivers too" on `/admin`.

Everything is seeded from ids, so the landscape is the same on every visit.
While the map moves (the admin placing a piece, a new piece settling in) the plateaus follow at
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

Reaching the end of a piece adds one animal to the herd, if it was read at a
reading pace: the reader keeps an internal count of the time the piece has been
open and visible (a hidden tab doesn't count), and the animal joins only once
that time is at least the piece's words ÷ 333 minutes. Arriving sooner, the
rail's goal blinks and waits, a note says how fast that was, and the animal
joins as soon as enough time has passed with the reader still at the end.
Nothing about this is sent anywhere. Each piece always
gives the same kind (sheep, cow or goat, picked from its id), and a piece only
counts once. The herd trails behind the shepherd and gathers round when they
stop; past 24 animals the rest are shown as a count. In the network view
there is no shepherd, but reading still earns animals.

The shepherd panel lists the herd by kind, each animal drawn (with a thin
black outline, as on the rail) with "×n"
(sheep ×3, cow ×1, goat ×0), ready for more kinds of animal to collect later.

Beside the article, the browser's scrollbar is replaced by a **rail**: the
reader's shepherd (in their outfit) walks down it as they scroll, and the
piece's animal waits at the bottom under "+1". Reaching it lights it up and, at
the same moment, the counter in the shepherd panel on the map shows "+1 sheep"
(or cow or goat) rising from it.

The herd lives in the browser (`localStorage`: the ids read to the end, where
the shepherd stands and the outfit). A **shepherd account** is optional: a
unique username and a passphrase (8+ characters), made in the shepherd panel
or by signing a piece. Logging in on another device merges what each device
has read and brings the outfit over; after that the browser keeps the account
key (`SHA-256(SITE_SALT + lower(username) + ":" + passphrase)`), not the
passphrase. Logging out clears the herd from that browser. The account key is
the same key a signed pen name always used, so anyone who signed pieces before
accounts existed gets a shepherd under that name the next time they sign.

### Signatures

`sig_key = SHA-256(SITE_SALT + lower(pen name) + ":" + passphrase)`. The server
derives the public mark as the first 8 Crockford-base32 characters of
`HMAC-SHA256(SIGNING_SECRET, sig_key)`, and stores a per-article
`HMAC(SIGNING_SECRET, "edit|" + id + "|" + sig_key)` that lets the same pen
name + passphrase edit or withdraw the piece.

A pen name used with a passphrase is a **shepherd's username**. The first
signed piece under a new name creates the shepherd; after that only its
passphrase (or a logged-in browser's key) can sign as it, and nobody can use
the name unsigned. New pieces send the passphrase itself (so the account can
be created and the passphrase kept for the admin); a logged-in browser sends
only the key. The `accounts` table holds the username, a check value
`HMAC(SIGNING_SECRET, "acct|" + key)`, the mark, the herd, the outfit and the
passphrase **encrypted** with AES-GCM under a key derived from
`SIGNING_SECRET`. `/admin` decrypts it on request, so the site owner can tell a
writer their passphrase; the About page says this plainly.

**Why a server secret (a change from the brief).** If the mark were computed in
the browser only, the server would have to trust whatever mark it was sent, so
anyone could copy someone else's mark onto their own piece. A public 40-bit mark
could also be brute-forced offline to recover short passphrases. Keying it with a
secret that never leaves Cloudflare fixes both. The same name + passphrase
always gives the same mark.

### Privacy and security

- D1 stores no IP address, user agent or time of day (dates are `YYYY-MM-DD`).
  Rate limiting uses a daily-rotating hash of the IP, held only in memory or KV for an hour.
- A shepherd account (the `accounts` table) holds the username, the ids of pieces
  read to the end, where the shepherd stands, the outfit, the encrypted passphrase
  and the dates it was made and last changed. Without an account the herd never
  leaves the browser. Deleting a shepherd removes all of it; their pieces stay up.
- Passphrases are readable by the admin. People are told so, on the About page and
  next to every passphrase field ("note it down"), and are asked not to reuse one.
- No cookies, analytics or third-party requests on reading pages; fonts and
  libraries are self-hosted. Turnstile loads only when a submit form opens.
- Machine translation runs on the server, through the Workers AI binding on the
  same Cloudflare account. Only the published text of pieces (and the admin's theme
  names) is sent to it, never anything about readers; the About page says so.
  Translations are kept in the `translations` table, keyed by a hash of the source
  text, and deleted when their piece is edited or removed.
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
then with `npm run dev:fake-translator` running on a fresh state (`rm -rf .wrangler` first).
That is `npm run dev` with a stand-in translator that marks text instead of
translating it (`TR·Follow the actors`), so the Turkish checks don't need Workers AI:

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

**Two languages.** The interface is written in English in the code; every string
goes through `t()` (`public/js/i18n.js`), which looks it up in the Turkish table
`public/js/i18n-tr.js` when the page is in Turkish. Static HTML is translated the
same way at start (`translatePage()`); the About pages are written out in both
languages and CSS shows the one matching `<html lang>`. `lang.js` runs first in the
`<head>`, so nothing is drawn in the wrong language, and switching reloads the page
on the same address. A unit test scans the code and pages and fails if a string has
no Turkish. The admin page stays in English. The 8-bit look's pixel font draws the
capital İ like a lower-case i, so `public/fonts/pixel-dotted-capital-i.woff2` (one
glyph, made by `scripts/make-dotted-i.py`) stands in for that letter only.

Pieces are translated on the server (`lib/translate.js`), only for pieces written in
the other language, through Workers AI: Meta's Llama 3.3 70B
(`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) first, then Google's Gemma 3 and a
small Llama, then Meta's `m2m100` translation model as a last resort; set
`TRANSLATE_MODEL` in `[env.production.vars]` to try another model first. Bodies are
sent as Markdown in parts of about 3,200 characters, with instructions to keep every
mark, link and `[1]`-style citation and to leave no English words behind; titles,
summaries, tags and notes go a dozen at a time as a numbered JSON object, and any the
model leaves out are asked for one by one. Each result is kept in the `translations`
table with the model that made it, under a hash of (translator, prompt version,
languages, kind, text), so each text is translated once, and again only after an
edit or a change of prompts. The API says which models were used
(`translation.models` on the map, `translation.model` on a piece). A body is shown translated
whole or not at all. Cited works keep their titles as published. The free Workers AI
allowance (10,000 "neurons" a day) covers a few dozen long pieces a day; when it
runs out, readers see the originals with a note until the next day, and the
translations already made stay. Local development and preview deployments have no
AI binding (wrangler can't run one offline), so pieces show as written there.

**The 8-bit test version (`public/8bit/`).** A parallel copy that leaves the original's files alone. `public/8bit/index.html` and `about.html` load the original `/css/site.css` and then `/8bit/css/8bit.css`, which only overrides the look. The logic modules (`api`, `dom`, `graph`, `layout`, `terrain`, `reader`, `form`, `herd`, `outfit`, `sources`, `editor`, `words`, `theme`) are imported straight from `/js/`, so the map editor, themes, day/night and the reading pace work the same in both. Only the drawing modules are copied under `public/8bit/js/`: `pixels.js` (sprite and grid helpers), `plateau.js` (pixel plateaus with a darker rim, paths, rivers, painted rivers and their names, mountains, villages, bridges, animals), `shepherd.js` (the sprite shepherd), `map.js` (square tiles, pixel labels), and `app.js`, `rail.js`, `shepherd-panel.js` (base path `/8bit`, pixel sprites). `public/_redirects` serves `/8bit/a/*` and `/8bit/submit` from the 8-bit index page. The pixel and reading fonts are self-hosted in `public/fonts/` (OFL, see `PIXEL-FONTS-LICENSE.txt`). Delete `public/8bit/`, `public/_redirects`, `public/js/look.js` and the **8-bit** links (with their `look.js` script tags) in `public/index.html` and `about.html` to remove it; links the reader copies (and the form's messages) still use the canonical `/a/<id>` addresses, because `reader.js` and `form.js` are shared.

- **Edits are moderated.** An author's edit to a published piece is stored as a
  pending revision; the published version stays up until you apply it. Otherwise
  an approved piece could be swapped for spam afterwards.
- **Connections belong to the piece that declared them** (`flows.declared_by`). When an
  author edits their connections, links that other authors declared to their
  piece are left alone.
- **Additions to the brief's schema:** `external_url`, `edit_hash`, `sample`,
  `updated_at`, `account`, `flows.declared_by`, `flows.kind`, and `revisions`,
  `meta`, `sources`, `citations` and `accounts` tables. Schema changes to existing tables are applied automatically
  (see `MIGRATIONS` in `lib/schema.js`).
- **Turnstile and CSP:** the CSP allows `https://challenges.cloudflare.com` for
  scripts and frames. The widget couldn't be loaded from the development sandbox,
  so check the form once after deploying. If the widget looks broken and the
  browser console mentions `style-src`, add `'unsafe-inline'` to `style-src` in
  `public/_headers`.
- **Not built (optional in the brief):** caching positions in `localStorage` (the
  layout is deterministic and takes milliseconds), and community-detection hulls.
