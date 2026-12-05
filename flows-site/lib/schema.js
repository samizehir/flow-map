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
  updated_at   TEXT                             -- YYYY-MM-DD of the last approved edit
)`,
  `CREATE INDEX IF NOT EXISTS articles_status ON articles (status)`,
  `CREATE TABLE IF NOT EXISTS flows (
  source_id   TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- upstream article
  target_id   TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- article that builds on it
  note        TEXT,                                                    -- <= 200 chars: how the idea carries over
  declared_by TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE, -- the article whose form declared this flow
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
  flows        TEXT NOT NULL DEFAULT '{"builds_on":[],"feeds_into":[]}', -- JSON
  refs         TEXT,                            -- JSON list of references, or NULL for "unchanged"
  created_at   TEXT NOT NULL                    -- YYYY-MM-DD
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
  // A reader's herd, only if they chose to link it with a passphrase so it follows
  // them to other devices. The id is a keyed hash of a key the browser derived from
  // the passphrase; the passphrase itself never reaches the site.
  `CREATE TABLE IF NOT EXISTS herds (
  id         TEXT PRIMARY KEY,
  read       TEXT NOT NULL DEFAULT '[]',        -- JSON list of article ids, in the order they were read
  at         TEXT,                              -- JSON { kind: 'article' | 'village', id }: where the shepherd stands
  updated_at TEXT NOT NULL                      -- YYYY-MM-DD
)`,
  `CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`,
];

export const schemaSql = () =>
  [
    '-- Thought Flows database schema (generated from lib/schema.js by `npm run schema`).',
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
];
