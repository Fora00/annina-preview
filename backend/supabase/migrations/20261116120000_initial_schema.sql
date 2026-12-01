-- BauBau Barber — "Area Annina" database. Migration 1: the initial schema.
--
-- HOW MIGRATIONS WORK HERE (read before adding one)
--   * This folder is the ONLY source of truth for the database. There is no
--     schema.sql any more: the tests (test/sql.test.mjs) apply these files in
--     name order, exactly as `supabase db push` does.
--   * Never edit a migration that has been pushed to the real project. Change
--     the database with a NEW file: `supabase migration new <what>` (from
--     annina/backend/), then `supabase db push`.
--   * Every new table needs, in its own migration: `enable row level security`,
--     the `staff_only` policy, and `grant select, insert, update, delete … to
--     authenticated` (this file stops relying on Supabase's automatic grants).
--     anon gets nothing: the default-privileges line below sees to that.
--   * Not in here on purpose: Annina's address in `staff`. It is personal data
--     and is added once by hand (plan/annina/GO-LIVE.md).
--
-- SECURITY MODEL (read this before changing anything)
--   * Every table has row-level security ON and exactly one policy: the
--     signed-in user must be listed in `staff`. The public anon key can
--     therefore read and write NOTHING by itself.
--   * The public website never touches these tables. Its forms POST to the
--     `request` / `intake` edge functions, which write `inbox` rows with the
--     service role. Dog health data is never reachable without a login.
--   * Turn OFF "Allow new users to sign up" (Authentication → Sign In / Up)
--     and add Annina's address to `staff`. Both layers matter: with sign-up
--     off nobody else can create an account, and `is_staff()` would still
--     refuse a stranger who somehow had one.
--
-- Still idempotent (safe to run twice), so it can also be pasted into the SQL
-- editor of an empty project if the CLI is not at hand.

-- On Supabase pgcrypto already lives in the `extensions` schema and this is a no-op.
create extension if not exists pgcrypto;

-- -- who may use the app ------------------------------------------------------

create table if not exists staff (
  email text primary key check (email = lower(email))
);

-- Lower-case compare, because magic-link emails are normalised by the provider.
create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff where email = lower(auth.jwt() ->> 'email')
  );
$$;

-- -- clients and dogs ---------------------------------------------------------

create table if not exists owners (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  phone      text,
  email      text,
  notes      text,
  created_at timestamptz not null default now()
);

create table if not exists dogs (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid references owners(id) on delete set null,
  name         text not null,
  breed        text,
  birth_year   int check (birth_year between 1990 and 2100),
  weight_kg    numeric(5,1) check (weight_kg > 0),
  coat         text,          -- type of coat, e.g. "pelo corto, perde molto"
  health_notes text,          -- skin, heart, age, surgeries — the "cartella clinica"
  allergies    text,
  behaviour    text,          -- fears, bites, hates the dryer…
  products     text,          -- what works: "shampoo dermatologico X"
  notes        text,
  frequency    text,          -- how often it should come back
  created_at   timestamptz not null default now()
);
create index if not exists dogs_name_idx on dogs (lower(name));
create index if not exists dogs_owner_idx on dogs (owner_id);

-- A consent is a record of WHO said yes, WHEN, to WHICH wording. It is
-- append-only on purpose: never edit a consent, add a new one.
create table if not exists consents (
  id           uuid primary key default gen_random_uuid(),
  dog_id       uuid not null references dogs(id) on delete cascade,
  signed_name  text not null,
  text_version text not null,   -- which wording they agreed to
  source       text not null default 'form' check (source in ('form', 'paper')),
  signed_at    timestamptz not null default now()
);
create index if not exists consents_dog_idx on consents (dog_id);

create table if not exists visits (
  id            uuid primary key default gen_random_uuid(),
  dog_id        uuid not null references dogs(id) on delete cascade,
  visited_on    date not null default current_date,
  service       text,
  products_used text,
  notes         text,
  price_eur     numeric(6,2) check (price_eur >= 0),
  created_at    timestamptz not null default now()
);
create index if not exists visits_dog_idx on visits (dog_id, visited_on desc);

-- -- calendar -----------------------------------------------------------------

create table if not exists appointments (
  id           uuid primary key default gen_random_uuid(),
  dog_id       uuid references dogs(id) on delete set null,
  title        text not null,                 -- shown if there is no dog yet
  starts_at    timestamptz not null,
  duration_min int not null default 90 check (duration_min between 15 and 600),
  status       text not null default 'confirmed'
               check (status in ('confirmed', 'done', 'cancelled')),
  notes        text,
  created_at   timestamptz not null default now()
);
create index if not exists appointments_start_idx on appointments (starts_at);

-- -- public form submissions ---------------------------------------------------

-- Written ONLY by edge functions (service role). `payload` is untrusted text:
-- the app renders it with textContent, never as HTML.
create table if not exists inbox (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('booking', 'intake')),
  payload    jsonb not null,
  handled    boolean not null default false,
  -- How it ended: accepted (a dog/appointment was made), declined, or null = marked handled
  -- some other way (answered by phone). Open requests have handled = false and no outcome.
  outcome      text check (outcome in ('accepted', 'declined')),
  -- What she wanted the client to be told when declining (shown to her; sent once mail exists).
  outcome_note text check (char_length(outcome_note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists inbox_open_idx on inbox (handled, created_at desc);

-- -- calendar feed secret ------------------------------------------------------

-- One row. The `ics` edge function serves her calendar to anyone who knows the
-- token, so treat the feed URL like a password; regenerate to revoke it.
create table if not exists settings (
  id        boolean primary key default true check (id),
  ics_token text not null default encode(gen_random_bytes(24), 'hex')
);
insert into settings (id) values (true) on conflict do nothing;

-- -- opening hours and closures ------------------------------------------------

-- ONE row. `data` is the whole `Settings` object of _shared/availability.ts
-- (weekly windows, slot step, default duration, buffer, notice, horizon, capacity),
-- so the app, the `availability` function and the mock all read the same shape.
-- The seed below is the invented default; it must equal DEFAULT_SETTINGS there
-- (a test compares them). The settings page replaces it.
create table if not exists availability_settings (
  id   boolean primary key default true check (id),
  data jsonb not null
);
insert into availability_settings (id, data) values (true,
  '{"timezone":"Europe/Rome","weekly":{"1":[],"2":[["09:00","12:30"],["14:30","18:00"]],"3":[["09:00","12:30"],["14:30","18:00"]],"4":[["09:00","12:30"],["14:30","18:00"]],"5":[["09:00","12:30"],["14:30","18:00"]],"6":[["09:00","13:00"]],"7":[]},"slotStepMin":30,"defaultDurationMin":90,"bufferMin":15,"minNoticeHours":48,"maxDaysAhead":90,"capacity":1,"holdHours":48,"breeds":[{"id":"labrador-retriever","name":"Labrador Retriever","minutes":90},{"id":"shiba-inu","name":"Shiba Inu","minutes":120},{"id":"chihuahua","name":"Chihuahua","minutes":30},{"id":"pastore-tedesco","name":"Pastore Tedesco","minutes":120},{"id":"golden-retriever","name":"Golden Retriever","minutes":120},{"id":"yorkshire-terrier","name":"Yorkshire Terrier","minutes":45},{"id":"bulldog-francese","name":"Bulldog Francese","minutes":60},{"id":"barboncino","name":"Barboncino","minutes":90}]}'::jsonb
) on conflict do nothing;

-- Days the studio is closed (holidays, holiday trips). Both ends included.
create table if not exists closures (
  id        uuid primary key default gen_random_uuid(),
  starts_on date not null,
  ends_on   date not null,
  note      text,
  check (ends_on >= starts_on)
);
create index if not exists closures_range_idx on closures (ends_on, starts_on);

-- -- every email the app sent (or tried to) -----------------------------------

-- Written by the `send-confirmation` edge function (service role). Two jobs: a send is never
-- duplicated (one 'sent' row per request and kind), and a failure stays visible instead of
-- vanishing. The body is kept so she can see exactly what her client received.
create table if not exists emails (
  id           uuid primary key default gen_random_uuid(),
  inbox_id     uuid not null references inbox(id) on delete cascade,
  kind         text not null check (kind in ('accepted', 'declined')),
  to_email     text not null,
  subject      text not null,
  body_text    text not null,
  has_calendar boolean not null default false,
  status       text not null check (status in ('sent', 'failed')),
  provider_id  text,
  error        text check (char_length(error) <= 500),
  context      jsonb,          -- { appointment, note }: what is needed to send it again
  created_at   timestamptz not null default now()
);
create unique index if not exists emails_one_sent on emails (inbox_id, kind) where status = 'sent';
create index if not exists emails_created_idx on emails (created_at desc);

-- -- row-level security and privileges ----------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'staff', 'owners', 'dogs', 'consents', 'visits',
    'appointments', 'inbox', 'settings', 'availability_settings', 'closures', 'emails'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists staff_only on %I', t);
    -- Grants are written out, not inherited: a Supabase project may or may not grant new
    -- tables to the API roles automatically, and the app must work either way. Only the four
    -- verbs the app uses — TRUNCATE in particular ignores RLS, so authenticated never gets it.
    execute format('revoke all on %I from anon, authenticated', t);
    if t = 'staff' then
      -- Nobody edits the allow-list through the API; do it in the SQL editor.
      execute 'create policy staff_only on staff for select using (is_staff())';
      execute 'grant select on staff to authenticated';
    else
      execute format(
        'create policy staff_only on %I for all using (is_staff()) with check (is_staff())', t);
      execute format('grant select, insert, update, delete on %I to authenticated', t);
    end if;
  end loop;
end $$;

-- The anon role gets no table privileges at all, as a second wall behind RLS — also on tables
-- that later migrations create: Supabase grants new public tables to anon by default, and this
-- switches that off for tables created by this role (the one `supabase db push` runs as).
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- -- turn a /scheda/ submission into owner + dog + consent, atomically ---------

-- SECURITY INVOKER (the default): runs with the caller's rights, so RLS applies
-- and only staff can use it. One transaction — a failure leaves no half-made dog.
create or replace function import_intake(p_inbox_id uuid) returns uuid
language plpgsql as $$
declare
  i   inbox%rowtype;
  v_owner uuid;
  v_dog   uuid;
begin
  select * into i from inbox where id = p_inbox_id and kind = 'intake' and not handled;
  if not found then
    raise exception 'richiesta non trovata o già gestita';
  end if;

  insert into owners (name, phone, email)
  values (i.payload->>'owner_name', nullif(i.payload->>'owner_phone', ''), nullif(i.payload->>'owner_email', ''))
  returning id into v_owner;

  insert into dogs (owner_id, name, breed, birth_year, weight_kg, coat, health_notes, allergies, behaviour)
  values (
    v_owner,
    i.payload->>'dog_name',
    nullif(i.payload->>'breed', ''),
    case when i.payload->>'birth_year' ~ '^\d{4}$' then (i.payload->>'birth_year')::int end,
    case when replace(i.payload->>'weight_kg', ',', '.') ~ '^\d{1,3}(\.\d)?$'
         then replace(i.payload->>'weight_kg', ',', '.')::numeric end,
    nullif(i.payload->>'coat', ''),
    nullif(i.payload->>'health_notes', ''),
    nullif(i.payload->>'allergies', ''),
    nullif(i.payload->>'behaviour', '')
  ) returning id into v_dog;

  insert into consents (dog_id, signed_name, text_version, source, signed_at)
  values (v_dog, i.payload->>'signed_name', i.payload->>'consent_version', 'form', i.created_at);

  update inbox set handled = true, outcome = 'accepted' where id = p_inbox_id;
  return v_dog;
end $$;

-- -- decline a request (booking or first-visit form) --------------------------------

-- Closing it releases the time it was holding (the calendar only counts open requests) and
-- keeps it in the history as declined, with the note she may have written. SECURITY INVOKER:
-- RLS applies, so only staff can call it. Refuses a request that is already answered.
create or replace function decline_inbox(p_inbox_id uuid, p_note text default null) returns void
language plpgsql as $$
begin
  update inbox
     set handled = true, outcome = 'declined', outcome_note = nullif(left(btrim(coalesce(p_note, '')), 500), '')
   where id = p_inbox_id and not handled;
  if not found then
    raise exception 'richiesta non trovata o già gestita';
  end if;
end $$;

-- -- turn a /prenota/ request into dog + (optional) appointment ----------------

-- `p_dog_id` set  → the dog is already on file (a returning client): reuse it.
-- `p_dog_id` null → create the owner and the dog from the request.
-- `p_starts_at` null → no appointment yet, just the file. One transaction.
create or replace function import_booking(
  p_inbox_id    uuid,
  p_dog_id      uuid default null,
  p_starts_at   timestamptz default null,
  p_duration_min int default 90
) returns uuid
language plpgsql as $$
declare
  i       inbox%rowtype;
  v_owner uuid;
  v_dog   uuid := p_dog_id;
begin
  select * into i from inbox where id = p_inbox_id and kind = 'booking' and not handled;
  if not found then
    raise exception 'richiesta non trovata o già gestita';
  end if;

  if v_dog is null then
    insert into owners (name, phone, email)
    values (i.payload->>'nome', nullif(i.payload->>'telefono', ''), nullif(i.payload->>'email', ''))
    returning id into v_owner;

    insert into dogs (owner_id, name, breed)
    values (v_owner, i.payload->>'cane', nullif(i.payload->>'razza', ''))
    returning id into v_dog;
  end if;

  if p_starts_at is not null then
    insert into appointments (dog_id, title, starts_at, duration_min, notes)
    values (
      v_dog, i.payload->>'cane', p_starts_at, p_duration_min,
      nullif(concat_ws(E'\n', nullif(i.payload->>'servizio', ''), nullif(i.payload->>'messaggio', '')), '')
    );
  end if;

  update inbox set handled = true, outcome = 'accepted' where id = p_inbox_id;
  return v_dog;
end $$;

-- -- add a dog by hand (a client at the desk or on the phone), atomically ------

-- Owner + dog (+ a consent signed on paper) in one transaction. SECURITY INVOKER,
-- so RLS applies and only staff can call it. Only the whitelisted columns are read
-- from the json, whatever else the caller sends.
create or replace function create_dog(p_dog jsonb, p_owner jsonb default '{}'::jsonb, p_paper_consent text default null)
returns uuid language plpgsql as $$
declare
  v_owner uuid;
  v_dog   uuid;
  v_name  text := nullif(btrim(coalesce(p_dog->>'name', '')), '');
  v_owner_name text := nullif(btrim(coalesce(p_owner->>'name', '')), '');
  v_phone text := nullif(btrim(coalesce(p_owner->>'phone', '')), '');
  v_email text := nullif(btrim(coalesce(p_owner->>'email', '')), '');
  v_consent text := nullif(btrim(coalesce(p_paper_consent, '')), '');
begin
  if v_name is null then raise exception 'Il cane ha bisogno di un nome.'; end if;
  if (v_phone is not null or v_email is not null) and v_owner_name is null then
    raise exception 'Scrivi anche il nome del proprietario.';
  end if;
  if v_owner_name is not null then
    insert into owners (name, phone, email) values (v_owner_name, v_phone, v_email) returning id into v_owner;
  end if;
  insert into dogs (owner_id, name, breed, birth_year, weight_kg, coat, health_notes, allergies, behaviour, products, notes, frequency)
  values (
    v_owner, v_name,
    nullif(btrim(coalesce(p_dog->>'breed', '')), ''),
    nullif(p_dog->>'birth_year', '')::int,
    nullif(p_dog->>'weight_kg', '')::numeric,
    nullif(btrim(coalesce(p_dog->>'coat', '')), ''),
    nullif(btrim(coalesce(p_dog->>'health_notes', '')), ''),
    nullif(btrim(coalesce(p_dog->>'allergies', '')), ''),
    nullif(btrim(coalesce(p_dog->>'behaviour', '')), ''),
    nullif(btrim(coalesce(p_dog->>'products', '')), ''),
    nullif(btrim(coalesce(p_dog->>'notes', '')), ''),
    nullif(btrim(coalesce(p_dog->>'frequency', '')), '')
  ) returning id into v_dog;
  if v_consent is not null then
    insert into consents (dog_id, signed_name, text_version, source) values (v_dog, v_consent, 'carta', 'paper');
  end if;
  return v_dog;
end $$;

-- -- the calendar feed link is a password: replace it if it ever leaks ---------

-- `set search_path`: on Supabase gen_random_bytes lives in the `extensions` schema, which the
-- API roles may not have on their path. Pinning it here makes the call independent of that.
create or replace function rotate_ics_token() returns text
language plpgsql set search_path = public, extensions as $$
declare v text;
begin
  update settings set ics_token = encode(gen_random_bytes(24), 'hex') returning ics_token into v;
  if v is null then raise exception 'Impostazioni non trovate.'; end if;
  return v;
end $$;
