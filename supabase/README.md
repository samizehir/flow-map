# Submission & moderation backend

Postgres, auth and row-level security on Supabase. The site stays static on
Netlify; this is the database behind it.

    contributor draws + fills the form  ->  flows row, status = 'pending'
    admin approves in /#/review         ->  status = 'approved'
    public map                          ->  reads approved rows only, live

## One-time setup

### 1. Run the migration

Supabase dashboard → **SQL Editor** → **New query** → paste all of
`migrations/0001_init.sql` → **Run**.

It creates `profiles` and `flows`, the triggers, the row-level security
policies, and adds `flows` to the realtime publication.

### 2. Create your account

Open the deployed site (or `npm run dev`) at `/#/add`, choose **Need an
account?**, and sign up. Email confirmation is on, so click the link in the
email before signing in.

### 3. Make yourself an admin

Every new account is a `contributor`. Promote yours in the SQL editor:

```sql
update public.profiles
set role = 'admin'
where email = 'you@example.com';
```

Then `/#/review` becomes available. Do this for yourself only — an admin can
publish to the public map.

### 4. Configure the app

`.env` in the repo root, which is gitignored:

    VITE_SUPABASE_URL=https://<project>.supabase.co
    VITE_SUPABASE_ANON_KEY=<anon key>

For Netlify, set the same two under **Site settings → Environment variables**
and redeploy. Without them the app falls back to `public/flows.geojson` and
hides submission and review, so a missing config degrades rather than breaks.

## Why the anon key is safe in the browser

It identifies the project, it does not grant access. Every table has row-level
security on, so the key can only do what the policies allow: read approved
flows, and — once signed in — insert your own submissions.

**The `service_role` key bypasses row-level security entirely.** It must never
be in `.env`, in the repo, or in anything sent to a browser. Keep it in the
Supabase dashboard.

## What the policies guarantee

| Who | Can do |
|---|---|
| Anonymous visitor | Read `status = 'approved'` only |
| Contributor | All the above, plus insert, and read/edit/delete **their own** rows while `status = 'pending'` |
| Admin | Read everything, change `status`, delete anything |

Three things are enforced by triggers rather than trusted from the client:

- `submitted_by` is set from `auth.uid()` on insert, so a submission cannot be
  attributed to someone else.
- `status` is forced to `'pending'` on insert for non-admins, so nobody can
  POST a pre-approved row straight to the API.
- On update, a non-admin cannot change `status`, `review_note`, `reviewed_by`
  or `submitted_by` — so editing a pending record cannot promote it.

`is_admin()` is `SECURITY DEFINER` so that policies on `profiles` can call it
without recursing through `profiles`' own policies.

The UI's `isAdmin` flag only decides what to render. It is not the security
boundary; Postgres is. A contributor who flipped that flag in their own browser
would still be refused.

## Prices are not in the database

Commodity price series stay in `data/prices/` and compile to
`public/prices.json` via `npm run build:prices`. They are versioned reference
data, not user submissions: keeping them in the repo means a valuation is
reproducible from a given commit, which a mutable table would not give you.

## Migrating the existing records

The two Survey123 demo flows still live in `public/flows.geojson`. To move them
in, insert each feature with `legacy_id` set to its GlobalID — the column is
unique, so re-running the import cannot duplicate them. Worth doing only once
the real shapefile geometry is in place, since the current coordinates are
placeholders.

## Operational notes

- **Email limits.** Supabase's built-in SMTP is rate-limited to a handful of
  messages per hour — fine for a few contributors, not for a launch. Configure
  custom SMTP under Authentication → Emails before onboarding a group.
- **Data protection.** Contributor accounts mean you hold personal data
  (email addresses). Worth a thought if contributors span institutions.
- **Approval is publication.** Approving makes a flow publicly readable
  immediately. The review queue shows the drawn line and the headline figures
  before you commit for exactly that reason.
