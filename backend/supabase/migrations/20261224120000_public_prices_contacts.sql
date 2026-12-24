-- Migration 3: what the public site shows and Annina edits by herself — prices and contacts.
--
-- The site reads both while it is BUILT, with the public anon key (site/src/lib/public-data.ts),
-- so these are the only two tables anon may read: explicit columns, only the visible prices,
-- never a write. Everything else stays closed (migration 1; test/sql.test.mjs checks the list).
-- Both start empty: the site's example prices are invented and must not look like real data.
-- The formats are the ones of functions/_shared/studio-info.ts, which the app checks first.
-- Idempotent, like the others.

create table if not exists listino (
  id           uuid primary key default gen_random_uuid(),
  taglia       text not null check (length(trim(taglia)) between 1 and 80),
  esempio      text check (length(esempio) <= 120),
  -- "da …" in euro cents; null = "su richiesta".
  prezzo_cents integer check (prezzo_cents between 0 and 1000000),
  ordine       integer not null default 0,
  visibile     boolean not null default true
);
create index if not exists listino_order_idx on listino (ordine, taglia);

-- ONE row. Null = not shown on the site.
create table if not exists contatti (
  id        boolean primary key default true check (id),
  whatsapp  text check (whatsapp ~ '^[1-9][0-9]{7,14}$'),       -- digits with country code, as wa.me wants
  telefono  text check (telefono ~ '^[+]?[0-9][0-9 ]{4,19}$'),  -- as people read it
  email     text check (length(email) <= 160 and email ~ '^[^[:space:]@<>"?&]+@[^[:space:]@<>"?&]+[.][^[:space:]@<>"?&]+$'),
  indirizzo text check (length(trim(indirizzo)) between 1 and 200),
  orari     text check (length(trim(orari)) between 1 and 300),
  maps      text check (length(maps) <= 500 and maps ~ '^https://((www[.])?google[.](com|it)/maps|maps[.]google[.](com|it)/|maps[.]app[.]goo[.]gl/|goo[.]gl/maps/|share[.]google/)[^[:space:]<>"]*$'),
  instagram text check (instagram ~ '^https://www[.]instagram[.]com/[A-Za-z0-9._]{1,30}/$')
);
insert into contatti (id) values (true) on conflict do nothing;

do $$
declare t text;
begin
  foreach t in array array['listino', 'contatti'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists staff_only on %I', t);
    execute format('drop policy if exists public_read on %I', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('create policy staff_only on %I for all using (is_staff()) with check (is_staff())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('grant select, insert, update, delete on %I to service_role', t);
  end loop;
end $$;

-- The public part, column by column: a column added later is NOT public until it is listed here.
grant select (taglia, esempio, prezzo_cents, ordine, visibile) on listino to anon;
create policy public_read on listino for select to anon using (visibile);
grant select (whatsapp, telefono, email, indirizzo, orari, maps, instagram) on contatti to anon;
create policy public_read on contatti for select to anon using (true);
