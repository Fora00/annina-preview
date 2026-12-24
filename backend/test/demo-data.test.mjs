// The demo data for the online app: it loads on the real schema, and remove.sql takes away the
// demo (also what was made from it) and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const dir = new URL("../supabase/", import.meta.url);
const sql = (f) => readFileSync(new URL(f, dir), "utf8");
const count = async (db, t, where = "true") => (await db.query(`select count(*)::int as n from ${t} where ${where}`)).rows[0].n;
const ALL = ["owners", "dogs", "consents", "visits", "appointments", "inbox", "emails", "listino"];

test("demo data: load, use, remove; real data stays exactly as it was", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create schema auth; create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;`);
  for (const f of readdirSync(new URL("migrations/", dir)).sort()) await db.exec(sql(`migrations/${f}`));
  // real-looking rows, with every way of having no email
  await db.exec(`insert into staff (email) values ('a@example.com');
    insert into owners (name, email) values ('Vera', 'vera@example.com'), ('Senza email', null);
    insert into dogs (owner_id, name) select id, 'Fido' from owners;
    insert into dogs (name) values ('Senza padrone');
    insert into visits (dog_id) select id from dogs; insert into consents (dog_id, signed_name, text_version) select id, 'x', 'y' from dogs;
    insert into appointments (dog_id, title, starts_at) select id, name, now() from dogs;
    insert into appointments (title, starts_at) values ('Senza cane', now());
    insert into listino (taglia, prezzo_cents) values ('Vera', 3500);
    insert into inbox (kind, payload) values ('booking', '{"nome":"Vera","email":"vera@example.com"}'), ('intake', '{"owner_name":"X"}');`);
  const snapshot = async () => Object.fromEntries(await Promise.all(ALL.map(async (t) => [t, (await db.query(`select * from ${t} order by id`)).rows])));
  const before = await snapshot();

  await db.exec(sql("demo/load.sql"));
  assert.equal(await count(db, "dogs", "name like '%(demo)'"), 3);
  assert.equal(await count(db, "appointments", "title like '%(demo)' and (starts_at at time zone 'Europe/Rome')::date = (now() at time zone 'Europe/Rome')::date"), 1, "one today");
  const request = (await db.query(`select id from inbox where not handled and payload->>'cane' = 'Pepe (demo)'`)).rows;
  assert.equal(request.length, 1, "one waiting request");

  // somebody tries the app: accepts the request, books a demo dog
  await db.exec(`select set_config('request.jwt.claims', '{"email":"a@example.com"}', false)`);
  await db.query(`select import_booking($1, null, now(), 30)`, [request[0].id]);
  await db.exec(`insert into appointments (dog_id, title, starts_at) select id, name, now() from dogs where name = 'Nuvola (demo)'`);
  assert.equal(await count(db, "dogs", "name like '%(demo)'"), 4);

  await db.exec(sql("demo/remove.sql"));
  assert.deepEqual(await snapshot(), before);
  await db.exec(sql("demo/remove.sql")); // nothing left: harmless
  await db.exec(sql("demo/load.sql"));   // and it can be loaded again
  assert.equal(await count(db, "dogs", "name like '%(demo)'"), 3);
});
