-- Flow Map — initial schema
--
-- Run this once in the Supabase SQL editor
-- (Dashboard → SQL Editor → New query → paste → Run).
--
-- It creates two tables and the row-level security that implements the
-- moderation workflow:
--
--   * anyone, signed in or not, can read APPROVED flows
--   * a signed-in contributor can submit, and can see and edit their own
--     submissions while those are still pending
--   * only an admin can approve or reject
--
-- The rules live in the database rather than in the app, so a contributor
-- cannot approve their own work by calling the API directly. The browser only
-- ever holds the anon key, which grants nothing beyond these policies.

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text,
  display_name text,
  role         text not null default 'contributor'
                 check (role in ('contributor', 'admin')),
  created_at   timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth user. role drives every admin-only policy below.';

-- A profile is created automatically on signup, so the app never has to.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Admin test, as SECURITY DEFINER so that policies on profiles can call it
-- without recursing back through profiles' own row-level security.
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------------
-- flows
-- ---------------------------------------------------------------------------

create table if not exists public.flows (
  id           uuid primary key default gen_random_uuid(),
  status       text not null default 'pending'
                 check (status in ('pending', 'approved', 'rejected')),

  -- GeoJSON geometry and properties, stored in exactly the shape the map
  -- consumes, so a row and a feature in flows.geojson are interchangeable.
  geometry     jsonb not null,
  properties   jsonb not null default '{}'::jsonb,

  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),

  reviewed_by  uuid references auth.users (id) on delete set null,
  reviewed_at  timestamptz,
  review_note  text,

  -- Survey123 GlobalID, for rows migrated out of the original export.
  legacy_id    text unique,

  updated_at   timestamptz not null default now(),

  -- Reject anything that is not a usable line at write time rather than
  -- discovering it when the map fails to draw.
  constraint flows_geometry_is_line check (
    geometry ->> 'type' in ('LineString', 'MultiLineString')
    and jsonb_array_length(geometry -> 'coordinates') >= 2
  )
);

comment on table public.flows is
  'One row per submitted flow. Only status = approved is publicly readable.';

-- Promoted for indexing and filtering; properties remains the source of truth.
alter table public.flows
  add column if not exists nature_of_flow text
    generated always as (properties ->> 'nature_of_flow') stored;

alter table public.flows
  add column if not exists resource_type text
    generated always as (properties ->> 'resource_type') stored;

create index if not exists flows_status_idx on public.flows (status);
create index if not exists flows_submitted_by_idx on public.flows (submitted_by);
create index if not exists flows_nature_idx on public.flows (nature_of_flow);
create index if not exists flows_properties_idx on public.flows using gin (properties);

-- Keep updated_at honest.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists flows_touch_updated_at on public.flows;
create trigger flows_touch_updated_at
  before update on public.flows
  for each row execute function public.touch_updated_at();

-- Ownership and status are set by the database, not by the client. Without
-- this a contributor could POST status = 'approved' straight to the API.
create or replace function public.enforce_submission_defaults()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.submitted_by := auth.uid();
  new.submitted_at := now();
  new.reviewed_by  := null;
  new.reviewed_at  := null;
  if not public.is_admin() then
    new.status := 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists flows_enforce_submission on public.flows;
create trigger flows_enforce_submission
  before insert on public.flows
  for each row execute function public.enforce_submission_defaults();

-- A contributor editing their own pending row must not be able to promote it.
create or replace function public.enforce_status_transitions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    new.status       := old.status;
    new.reviewed_by  := old.reviewed_by;
    new.reviewed_at  := old.reviewed_at;
    new.review_note  := old.review_note;
    new.submitted_by := old.submitted_by;
  elsif new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists flows_enforce_status on public.flows;
create trigger flows_enforce_status
  before update on public.flows
  for each row execute function public.enforce_status_transitions();

-- ---------------------------------------------------------------------------
-- row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.flows    enable row level security;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_select_self_or_admin on public.profiles;
create policy profiles_select_self_or_admin on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles
  for all using (public.is_admin()) with check (public.is_admin());

-- flows ---------------------------------------------------------------------
-- The public map. Deliberately available to the anon role.
drop policy if exists flows_select_approved on public.flows;
create policy flows_select_approved on public.flows
  for select using (status = 'approved');

drop policy if exists flows_select_own on public.flows;
create policy flows_select_own on public.flows
  for select to authenticated using (submitted_by = auth.uid());

drop policy if exists flows_select_admin on public.flows;
create policy flows_select_admin on public.flows
  for select to authenticated using (public.is_admin());

drop policy if exists flows_insert_authenticated on public.flows;
create policy flows_insert_authenticated on public.flows
  for insert to authenticated with check (auth.uid() is not null);

-- Own work stays editable only while it is still waiting for review.
drop policy if exists flows_update_own_pending on public.flows;
create policy flows_update_own_pending on public.flows
  for update to authenticated
  using (submitted_by = auth.uid() and status = 'pending')
  with check (submitted_by = auth.uid());

drop policy if exists flows_update_admin on public.flows;
create policy flows_update_admin on public.flows
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists flows_delete_own_pending on public.flows;
create policy flows_delete_own_pending on public.flows
  for delete to authenticated
  using (submitted_by = auth.uid() and status = 'pending');

drop policy if exists flows_delete_admin on public.flows;
create policy flows_delete_admin on public.flows
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- realtime
-- ---------------------------------------------------------------------------
-- Lets the map update the moment a flow is approved, without a redeploy.
-- Realtime respects the policies above, so subscribers still only receive
-- rows they are allowed to read.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'flows'
  ) then
    alter publication supabase_realtime add table public.flows;
  end if;
end
$$;
