// The database schema. This file is the source of truth: the API applies it
// on first use (every statement is idempotent), and `npm run schema` writes
// the same statements to schema.sql for anyone who prefers to run it by hand
// in the Cloudflare D1 console.
//
// Privacy: no column holds an IP address, user agent or precise timestamp.
// Dates are YYYY-MM-DD only.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS articles (
  id           TEXT PRIMARY KEY,                -- 10-char random base32
  title        TEXT NOT NULL,                   -- <= 160 chars
  pen_name     TEXT NOT NULL DEFAULT 'Anonymous', -- <= 40 chars
  signature    TEXT,                            -- 8-char mark, never the passphrase
  edit_hash    TEXT,                            -- keyed hash that lets the author edit; never shown
  body         TEXT NOT NULL DEFAULT '',        -- Markdown, <= 100 KB; may be empty if external_url is set
  summary      TEXT,                            -- <= 300 chars
  external_url TEXT,                            -- optional https:// link to the piece elsewhere
  tags         TEXT NOT NULL DEFAULT '[]',      -- JSON array of lowercase strings
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected')),
  sample       INTEGER NOT NULL DEFAULT 0,      -- 1 for the shipped sample articles
  created_at   TEXT NOT NULL,                   -- YYYY-MM-DD
  updated_at   TEXT,                            -- YYYY-MM-DD of the last approved edit
  account      TEXT,                            -- the shepherd account that signed it (accounts.id), if any
  words        INTEGER,                         -- words in the body (sizes its plateau); see public/js/words.js
  lang         TEXT NOT NULL DEFAULT 'en'       -- the language it was written in: 'en' or 'tr'
)`,
  `CREATE INDEX IF NOT EXISTS articles_status ON articles (status)`,
  // Connections between pieces. Each runs from the piece connected to (source)
  // into the piece that declared it (target). See public/js/connections.js.
  `CREATE TABLE IF NOT EXISTS flows (
  source_id   TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- the piece connected to
  target_id   TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- the piece that critiques, comments on, builds on or relates to it
  note        TEXT,                                                    -- <= 200 chars: how they connect
  declared_by TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- the article whose form declared this connection
  kind        TEXT NOT NULL DEFAULT 'builds_on' CHECK (kind IN ('critique', 'comment', 'builds_on', 'related')),
  PRIMARY KEY (source_id, target_id),
  CHECK (source_id <> target_id)
)`,
  `CREATE INDEX IF NOT EXISTS flows_target ON flows (target_id)`,
  `CREATE INDEX IF NOT EXISTS flows_declared_by ON flows (declared_by)`,
  `CREATE TABLE IF NOT EXISTS revisions (
  article_id   TEXT PRIMARY KEY REFERENCES articles (id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  summary      TEXT,
  body         TEXT NOT NULL DEFAULT '',
  external_url TEXT,
  tags         TEXT NOT NULL DEFAULT '[]',
  flows        TEXT NOT NULL DEFAULT '{"connections":[]}', -- JSON
  refs         TEXT,                            -- JSON list of references, or NULL for "unchanged"
  created_at   TEXT NOT NULL,                   -- YYYY-MM-DD
  lang         TEXT NOT NULL DEFAULT 'en'
)`,
  // References: the sub-layer of sources articles cite. One row per distinct
  // address, so a source cited by several articles is shared between them.
  `CREATE TABLE IF NOT EXISTS sources (
  id         TEXT PRIMARY KEY,                  -- 10-char random base32
  url        TEXT NOT NULL UNIQUE,              -- normalised https:// address (DOIs become https://doi.org/...)
  title      TEXT NOT NULL,                     -- the title it was first cited under
  kind       TEXT NOT NULL DEFAULT 'web' CHECK (kind IN ('web', 'pdf', 'doi')),
  created_at TEXT NOT NULL                      -- YYYY-MM-DD
)`,
  `CREATE TABLE IF NOT EXISTS citations (
  article_id TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE,
  source_id  TEXT NOT NULL REFERENCES sources (id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,                  -- the n in [n] in the article body
  title      TEXT NOT NULL,                     -- how this article names the source (<= 200)
  note       TEXT,                              -- <= 200: what the article takes from it
  PRIMARY KEY (article_id, source_id)
)`,
  `CREATE INDEX IF NOT EXISTS citations_source ON citations (source_id)`,
  // Shepherd accounts: a username and passphrase that sign pieces and carry a
  // reader's herd and outfit between devices. The passphrase is kept encrypted
  // so the site admin can read it back (to help someone who has lost theirs).
  `CREATE TABLE IF NOT EXISTS accounts (
  id         TEXT PRIMARY KEY,                  -- the username in lower case: unique
  username   TEXT NOT NULL,                     -- as the shepherd wrote it (<= 40 chars)
  pass_check TEXT NOT NULL,                     -- HMAC(SIGNING_SECRET, "acct|" + key): checks the passphrase at login
  pass_enc   TEXT NOT NULL,                     -- the passphrase, AES-GCM encrypted with a key derived from SIGNING_SECRET
  signature  TEXT NOT NULL,                     -- the public 8-character mark
  read       TEXT NOT NULL DEFAULT '[]',        -- JSON list of article ids read to the end, in order
  at         TEXT,                              -- JSON { kind: 'article' | 'village', id }: where the shepherd stands
  outfit     TEXT,                              -- JSON: hat and clothes
  created_at TEXT NOT NULL,                     -- YYYY-MM-DD
  updated_at TEXT NOT NULL                      -- YYYY-MM-DD
)`,
  // Machine translations of published text (see lib/translate.js), keyed by a
  // hash of the translator, the two languages and the source text. A piece's
  // translations are deleted when it is edited or removed.
  `CREATE TABLE IF NOT EXISTS translations (
  key        TEXT PRIMARY KEY,                  -- hash of translator, languages and source text
  article_id TEXT,                              -- the piece the text belongs to; NULL for tags and theme names
  text       TEXT NOT NULL,                     -- the translation
  model      TEXT                               -- the model that made it
)`,
  `CREATE INDEX IF NOT EXISTS translations_article ON translations (article_id)`,
  `CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`,
];

export const schemaSql = () =>
  [
    '-- Pondering on Plateaus database schema (generated from lib/schema.js by `npm run schema`).',
    '-- The API applies this automatically on first use; running it by hand is optional.',
    '',
    ...SCHEMA.map((s) => `${s};\n`),
  ].join('\n');

/**
 * Changes to tables that may already exist from an earlier version. Each entry
 * is tried in turn: `check` fails (throws) when the change is still needed.
 */
export const MIGRATIONS = [
  { check: 'SELECT refs FROM revisions LIMIT 0', apply: 'ALTER TABLE revisions ADD COLUMN refs TEXT' },
  { check: 'SELECT kind FROM flows LIMIT 0', apply: "ALTER TABLE flows ADD COLUMN kind TEXT NOT NULL DEFAULT 'builds_on'" },
  { check: 'SELECT account FROM articles LIMIT 0', apply: 'ALTER TABLE articles ADD COLUMN account TEXT' },
  { check: 'SELECT words FROM articles LIMIT 0', apply: 'ALTER TABLE articles ADD COLUMN words INTEGER' },
  { check: 'SELECT lang FROM articles LIMIT 0', apply: "ALTER TABLE articles ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'" },
  { check: 'SELECT lang FROM revisions LIMIT 0', apply: "ALTER TABLE revisions ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'" },
  { check: 'SELECT model FROM translations LIMIT 0', apply: 'ALTER TABLE translations ADD COLUMN model TEXT' },
];

/** Leftovers from earlier versions, removed on start-up (each is safe to repeat). */
export const CLEANUP = [
  // Herds linked by a separate passphrase, replaced by shepherd accounts.
  'DROP TABLE IF EXISTS herds',
  // The first translations, made before the model was recorded: redone with the better prompts.
  'DELETE FROM translations WHERE model IS NULL',
];
