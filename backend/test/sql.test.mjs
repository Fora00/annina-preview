// Runs the REAL migrations (supabase/migrations/*.sql, in name order, as `supabase db push`
// does) in a real PostgreSQL (PGlite, Postgres compiled to WebAssembly): the tables, the
// constraints, the row-level security that keeps dog records private, and the functions that
// turn a request into a dog (import_booking, import_intake) or refuse it (decline_inbox).
//
// What it imitates of Supabase, and nothing more:
//   - an `auth.jwt()` that reads the claims set with set_config('request.jwt.claims', …)
//   - the roles `anon` and `authenticated`, with Supabase's default privileges (both get ALL on
//     new tables), so the migration's own `revoke … from anon` is what actually keeps anon out
//   - optionally (`supabaseLike`), pgcrypto in an `extensions` schema the API roles do not have
//     on their path, and no automatic grants at all — the two ways a real project may differ
// "service role" (which edge functions use) is the superuser here: it bypasses RLS, as in Supabase.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { checkContacts } from "../supabase/functions/_shared/studio-info.ts";
import { DEFAULT_SETTINGS } from "../supabase/functions/_shared/availability.ts";

const MIGRATIONS_DIR = new URL("../supabase/migrations/", import.meta.url);
const MIGRATION_FILES = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
const MIGRATIONS = MIGRATION_FILES.map((f) => readFileSync(new URL(f, MIGRATIONS_DIR), "utf8"));
const migrate = async (db) => { for (const sql of MIGRATIONS) await db.exec(sql); };

async function fresh({ supabaseLike = false } = {}) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls; -- as on Supabase: the edge functions' role
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.jwt() to anon, authenticated;
  `);
  if (supabaseLike) {
    // As on Supabase: the extension sits in its own schema, which the migration session sees.
    await db.exec(`
      create schema extensions;
      grant usage on schema extensions to anon, authenticated;
      create extension pgcrypto with schema extensions;
      set search_path = public, extensions;
    `);
  } else {
    await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated;`);
  }
  await migrate(db);
  // Supabase also grants functions to the API roles; here the functions are created by the
  // migration itself (PUBLIC may execute them by default), so only tables need the emulation.
  return db;
}

const asStaff = async (db, email = "annina@example.com") => {
  await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ email })}', false); set role authenticated;`);
};
const asAnon = (db) => db.exec(`reset role; select set_config('request.jwt.claims', '', false); set role anon;`);
const asService = (db) => db.exec(`reset role;`); // the superuser stands in for the service role
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const rejects = async (promise, pattern) => {
  await assert.rejects(promise, (e) => (pattern.test(e.message) ? true : assert.fail(`wrong error: ${e.message}`)));
};

// A request as the edge function stores it (service role).
const booking = (db, over = {}) =>
  one(db, `insert into inbox (kind, payload) values ('booking', $1::jsonb) returning id`, [
    JSON.stringify({ nome: "Giulia Rossi", telefono: "333 123 4567", email: "giulia@example.com", cane: "Fido", razza: "Shiba Inu", razza_id: "shiba-inu",
      servizio: "Bagno", messaggio: "Ha paura del phon", slot: "2026-11-10T09:00:00.000Z", ...over }),
  ]).then((r) => r.id);
const intake = (db, over = {}) =>
  one(db, `insert into inbox (kind, payload) values ('intake', $1::jsonb) returning id`, [
    JSON.stringify({ owner_name: "Carla Blu", owner_phone: "333 999 0000", owner_email: "carla@example.com", dog_name: "Rex", breed: "Beagle",
      birth_year: "2019", weight_kg: "12,5", coat: "corto", health_notes: "pelle sensibile", signed_name: "Carla Blu", consent: "on",
      consent_version: "bozza-2026-11-05", ...over }),
  ]).then((r) => r.id);

/* ---- the schema itself ---------------------------------------------------------------- */

test("migration files are named as the Supabase CLI expects, with unique timestamps", () => {
  assert.ok(MIGRATION_FILES.length >= 1, "at least one migration");
  for (const f of MIGRATION_FILES) assert.match(f, /^\d{14}_[a-z0-9_]+\.sql$/, `${f}: <14-digit timestamp>_<name>.sql`);
  const stamps = MIGRATION_FILES.map((f) => f.slice(0, 14));
  assert.equal(new Set(stamps).size, stamps.length, "no two migrations share a timestamp");
  assert.ok(!readdirSync(new URL("../supabase/", import.meta.url)).includes("schema.sql"), "no second schema file next to the migrations");
});

test("the migrations run in real PostgreSQL, twice (still idempotent, for the SQL editor)", async () => {
  const db = await fresh();
  await migrate(db); // second run: every statement must tolerate the first
  const tables = (await db.query(`select table_name from information_schema.tables where table_schema='public' order by 1`)).rows.map((r) => r.table_name);
  for (const t of ["staff", "owners", "dogs", "consents", "visits", "appointments", "inbox", "settings", "availability_settings", "closures", "emails"]) {
    assert.ok(tables.includes(t), `table ${t} exists`);
  }
});

test("on a Supabase-like database (pgcrypto in `extensions`, no automatic grants) staff can still do everything", async () => {
  const db = await fresh({ supabaseLike: true });
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  assert.match((await one(db, `select ics_token from settings`)).ics_token, /^[0-9a-f]{48}$/);
  const id = await booking(db);
  await asStaff(db);
  await db.exec(`set search_path = public`); // the API role's path need not include `extensions`
  assert.equal((await db.query(`select * from staff`)).rows.length, 1);
  await db.query(`select import_booking($1, null, '2026-11-10T09:00:00Z', 90)`, [id]);
  assert.equal((await db.query(`select * from appointments`)).rows.length, 1);
  await db.query(`update availability_settings set data = jsonb_set(data, '{holdHours}', '24')`);
  await db.query(`insert into closures (starts_on, ends_on) values ('2026-12-24', '2026-12-26')`);
  await db.query(`delete from closures`);
  assert.match((await one(db, `select rotate_ics_token() as t`)).t, /^[0-9a-f]{48}$/, "rotate works without `extensions` on the caller's path");
  await asAnon(db);
  await rejects(db.query(`select * from dogs`), /permission denied/i);
});

test("without automatic grants, the service role (edge functions) can still read and write every table", async () => {
  // Annina's own project (2026-12-02) was created with automatic API grants OFF: service_role
  // had no SELECT and every function answered 500. Migration 2 writes the grants out.
  const db = await fresh({ supabaseLike: true });
  for (const t of TABLES.concat("emails", "listino", "contatti")) {
    const r = await one(db, `select has_table_privilege('service_role', $1, 'SELECT') as s, has_table_privilege('service_role', $1, 'INSERT') as i,
      has_table_privilege('service_role', $1, 'UPDATE') as u, has_table_privilege('service_role', $1, 'DELETE') as d,
      has_table_privilege('service_role', $1, 'TRUNCATE') as t`, [t]);
    assert.deepEqual([r.s, r.i, r.u, r.d, r.t], [true, true, true, true, false], `${t}: service_role rights`);
  }
  await db.exec(`set role service_role`);
  assert.ok((await one(db, `select data from availability_settings`)).data, "availability reads its settings");
  await db.exec(`reset role; create table later_feature (id int primary key);`);
  assert.equal((await one(db, `select has_table_privilege('service_role', 'later_feature', 'SELECT') as p`)).p, true, "later tables too");
});

test("the API roles never get TRUNCATE (it ignores row-level security)", async () => {
  const db = await fresh();
  for (const t of TABLES.concat("emails", "listino", "contatti")) {
    const r = await one(db, `select has_table_privilege('authenticated', $1, 'TRUNCATE') as a, has_table_privilege('anon', $1, 'TRUNCATE') as b`, [t]);
    assert.deepEqual([r.a, r.b], [false, false], `${t}: no TRUNCATE`);
  }
});

test("a table added by a LATER migration is still closed to anon by default", async () => {
  const db = await fresh(); // the emulation grants new tables to anon, as Supabase does
  await db.exec(`create table later_feature (id int primary key);`);
  assert.equal((await one(db, `select has_table_privilege('anon', 'later_feature', 'SELECT') as p`)).p, false);
});

test("row-level security is ON for every table", async () => {
  const db = await fresh();
  const rows = (await db.query(`select relname, relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relkind='r' order by 1`)).rows;
  assert.ok(rows.length >= 10);
  for (const r of rows) assert.equal(r.relrowsecurity, true, `${r.relname} has RLS`);
});

test("the settings seed in SQL is exactly DEFAULT_SETTINGS (read back from the database)", async () => {
  const db = await fresh();
  assert.deepEqual((await one(db, `select data from availability_settings`)).data, DEFAULT_SETTINGS);
});

test("settings is a singleton, with a 48-hex-character feed token", async () => {
  const db = await fresh();
  assert.match((await one(db, `select ics_token from settings`)).ics_token, /^[0-9a-f]{48}$/);
  await rejects(db.query(`insert into settings (id) values (false)`), /check|violates/i);
  await rejects(db.query(`insert into availability_settings (id, data) values (true, '{}')`), /duplicate|unique|violates/i);
});

/* ---- who can see what ------------------------------------------------------------------ */

const TABLES = ["staff", "owners", "dogs", "consents", "visits", "appointments", "inbox", "settings", "availability_settings", "closures"];

test("anon (the public key) can read and write NOTHING", async () => {
  const db = await fresh();
  await asAnon(db);
  for (const t of TABLES) {
    await rejects(db.query(`select * from ${t}`), /permission denied/i);
    await rejects(db.query(`insert into ${t} default values`), /permission denied/i);
  }
});

test("a signed-in user who is not in `staff` sees nothing and changes nothing", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com'); insert into owners (name) values ('Segreto');`);
  await asStaff(db, "stranger@example.com");
  for (const t of ["owners", "dogs", "inbox", "closures", "staff"]) assert.equal((await db.query(`select * from ${t}`)).rows.length, 0, `${t}: no rows visible`);
  await rejects(db.query(`insert into owners (name) values ('x')`), /row-level security/i);
  // Only SELECT is granted on `staff`, so a write fails at the privilege check, before RLS.
  await rejects(db.query(`insert into staff (email) values ('stranger@example.com')`), /permission denied/i);
  assert.equal((await db.query(`update owners set name='hacked' returning *`)).rows.length, 0, "an update matches no row");
  assert.equal((await db.query(`delete from owners returning *`)).rows.length, 0, "a delete matches no row");
});

test("no claims at all (not even signed in) is not staff", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  await db.exec(`reset role; select set_config('request.jwt.claims', '', false); set role authenticated;`);
  assert.equal((await one(db, `select is_staff() as s`)).s, false);
});

test("staff can use everything, and the email match ignores case", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  await asStaff(db, "Annina@Example.COM");
  assert.equal((await one(db, `select is_staff() as s`)).s, true);
  const owner = await one(db, `insert into owners (name, phone) values ('Mario', '1') returning id`);
  await db.query(`insert into dogs (owner_id, name) values ($1, 'Birillo')`, [owner.id]);
  assert.equal((await db.query(`select * from dogs`)).rows.length, 1);
  await db.query(`update availability_settings set data = jsonb_set(data, '{holdHours}', '24')`);
  assert.equal((await one(db, `select data->>'holdHours' as h from availability_settings`)).h, "24");
});

test("`staff` itself can be read by staff but never edited through the API", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  await asStaff(db);
  assert.equal((await db.query(`select * from staff`)).rows.length, 1);
  await rejects(db.query(`insert into staff (email) values ('me@example.com')`), /permission denied/i);
  await rejects(db.query(`delete from staff`), /permission denied/i);
  await rejects(db.query(`update staff set email = 'me@example.com'`), /permission denied/i);
});

test("the public cannot call the functions either", async () => {
  const db = await fresh();
  await asService(db);
  const id = await booking(db);
  await asAnon(db);
  await rejects(db.query(`select import_booking($1)`, [id]), /permission denied/i);
  await rejects(db.query(`select decline_inbox($1)`, [id]), /permission denied/i);
});

/* ---- constraints ------------------------------------------------------------------------ */

test("constraints refuse nonsense", async () => {
  const db = await fresh();
  await rejects(db.query(`insert into inbox (kind, payload) values ('spam', '{}')`), /check|violates/i);
  await rejects(db.query(`insert into inbox (kind, payload, outcome) values ('booking', '{}', 'maybe')`), /check|violates/i);
  await rejects(db.query(`insert into inbox (kind, payload, outcome_note) values ('booking', '{}', $1)`, ["x".repeat(501)]), /check|violates/i);
  await rejects(db.query(`insert into closures (starts_on, ends_on) values ('2026-12-25', '2026-12-24')`), /check|violates/i);
  await rejects(db.query(`insert into dogs (name, birth_year) values ('x', 1800)`), /check|violates/i);
  await rejects(db.query(`insert into dogs (name, weight_kg) values ('x', 0)`), /check|violates/i);
  await rejects(db.query(`insert into appointments (title, starts_at, duration_min) values ('x', now(), 5)`), /check|violates/i);
  await rejects(db.query(`insert into appointments (title, starts_at, status) values ('x', now(), 'weird')`), /check|violates/i);
  await rejects(db.query(`insert into consents (dog_id, signed_name, text_version, source) values (gen_random_uuid(), 'a', 'b', 'form')`), /foreign key|violates/i);
  await rejects(db.query(`insert into staff (email) values ('Not@Lower.it')`), /check|violates/i);
  const o = await one(db, `insert into inbox (kind, payload) values ('booking', '{}') returning outcome, handled, outcome_note`);
  assert.deepEqual([o.outcome, o.handled, o.outcome_note], [null, false, null], "a new request is open, with no outcome");
});

/* ---- import_booking: a request becomes a dog and an appointment ------------------------------- */

test("import_booking creates owner, dog and appointment, and records the outcome", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await asStaff(db);
  const dogId = (await one(db, `select import_booking($1, null, '2026-11-10T09:00:00Z', 90) as d`, [id])).d;
  const dog = await one(db, `select d.name, d.breed, o.name as owner, o.phone, o.email from dogs d join owners o on o.id = d.owner_id where d.id = $1`, [dogId]);
  assert.deepEqual({ ...dog }, { name: "Fido", breed: "Shiba Inu", owner: "Giulia Rossi", phone: "333 123 4567", email: "giulia@example.com" });
  const appt = await one(db, `select title, duration_min, status, notes, (extract(epoch from starts_at)*1000)::float8 as ms from appointments where dog_id = $1`, [dogId]);
  assert.equal(appt.title, "Fido");
  assert.equal(appt.duration_min, 90);
  assert.equal(appt.status, "confirmed");
  assert.equal(appt.notes, "Bagno\nHa paura del phon", "service and message, in that order");
  assert.equal(appt.ms, Date.parse("2026-11-10T09:00:00Z"));
  const row = await one(db, `select handled, outcome from inbox where id = $1`, [id]);
  assert.deepEqual({ ...row }, { handled: true, outcome: "accepted" });
});

test("import_booking: empty strings become NULL, no slot means no appointment", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db, { email: "", razza: "", servizio: "", messaggio: "" });
  await asStaff(db);
  const dogId = (await one(db, `select import_booking($1) as d`, [id])).d;
  const dog = await one(db, `select d.breed, o.email from dogs d join owners o on o.id = d.owner_id where d.id = $1`, [dogId]);
  assert.deepEqual({ ...dog }, { breed: null, email: null });
  assert.equal((await db.query(`select * from appointments`)).rows.length, 0);
  // and an appointment with neither service nor message has NULL notes, not an empty string
  const id2 = await booking(db, { servizio: "", messaggio: "" });
  const d2 = (await one(db, `select import_booking($1, null, '2026-11-11T09:00:00Z', 60) as d`, [id2])).d;
  assert.equal((await one(db, `select notes from appointments where dog_id = $1`, [d2])).notes, null);
});

test("import_booking reuses an existing dog (a returning client) instead of duplicating it", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const first = await booking(db);
  await asStaff(db);
  const dogId = (await one(db, `select import_booking($1, null, null, 90) as d`, [first])).d;
  await asService(db);
  const again = await booking(db, { nome: "Giulia Rossi", slot: "2026-12-01T09:00:00.000Z" });
  await asStaff(db);
  const same = (await one(db, `select import_booking($1, $2, '2026-12-01T09:00:00Z', 60) as d`, [again, dogId])).d;
  assert.equal(same, dogId);
  assert.equal((await one(db, `select count(*)::int as n from dogs`)).n, 1);
  assert.equal((await one(db, `select count(*)::int as n from owners`)).n, 1);
  assert.equal((await one(db, `select count(*)::int as n from appointments where dog_id = $1`, [dogId])).n, 1);
});

test("import_booking refuses an answered request, the wrong kind, and an unknown id", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  const wrong = await intake(db);
  await asStaff(db);
  await db.query(`select import_booking($1)`, [id]);
  await rejects(db.query(`select import_booking($1)`, [id]), /già gestita/);
  await rejects(db.query(`select import_booking($1)`, [wrong]), /non trovata/);
  await rejects(db.query(`select import_booking(gen_random_uuid())`), /non trovata/);
});

test("import_booking is all-or-nothing: a failure leaves no half-made dog", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await asStaff(db);
  // a duration the table refuses, AFTER the owner and dog were created inside the same call
  await rejects(db.query(`select import_booking($1, null, '2026-11-10T09:00:00Z', 5)`, [id]), /check|violates/i);
  for (const t of ["owners", "dogs", "appointments"]) assert.equal((await one(db, `select count(*)::int as n from ${t}`)).n, 0, `${t}: nothing left behind`);
  assert.equal((await one(db, `select handled from inbox where id = $1`, [id])).handled, false, "and the request is still open");
});

test("import_booking called by someone who is not staff finds nothing", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await asStaff(db, "stranger@example.com");
  await rejects(db.query(`select import_booking($1)`, [id]), /non trovata/);
  await asService(db);
  assert.equal((await one(db, `select count(*)::int as n from dogs`)).n, 0);
});

/* ---- import_intake: a signed first-visit form becomes a record ------------------------------------ */

test("import_intake creates owner, dog and the consent with the time it was signed", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await intake(db);
  const created = (await one(db, `select created_at from inbox where id = $1`, [id])).created_at;
  await asStaff(db);
  const dogId = (await one(db, `select import_intake($1) as d`, [id])).d;
  const dog = await one(db, `select name, breed, birth_year, weight_kg::float as kg, coat, health_notes from dogs where id = $1`, [dogId]);
  assert.deepEqual({ ...dog }, { name: "Rex", breed: "Beagle", birth_year: 2019, kg: 12.5, coat: "corto", health_notes: "pelle sensibile" });
  const consent = await one(db, `select signed_name, text_version, source, signed_at from consents where dog_id = $1`, [dogId]);
  assert.equal(consent.signed_name, "Carla Blu");
  assert.equal(consent.text_version, "bozza-2026-11-05");
  assert.equal(consent.source, "form");
  assert.equal(consent.signed_at.getTime(), created.getTime(), "signed_at is when the form was SENT, not when she imported it");
  assert.deepEqual({ ...(await one(db, `select handled, outcome from inbox where id = $1`, [id])) }, { handled: true, outcome: "accepted" });
});

test("import_intake reads year and weight strictly: junk becomes NULL, a comma decimal is a decimal", async () => {
  const cases = [
    [{ birth_year: "2019", weight_kg: "12,5" }, 2019, 12.5],
    [{ birth_year: "2019", weight_kg: "12.5" }, 2019, 12.5],
    [{ birth_year: "19", weight_kg: "12" }, null, 12],
    [{ birth_year: "abcd", weight_kg: "12.55" }, null, null],
    [{ birth_year: "20190", weight_kg: "1234" }, null, null],
    [{ birth_year: "", weight_kg: "" }, null, null],
    [{ birth_year: "1850", weight_kg: "0" }, null, null], // outside the table's limits: left empty, not an error
    [{ birth_year: "2101", weight_kg: "0,0" }, null, null],
  ];
  for (const [over, year, kg] of cases) {
    const db = await fresh();
    await asService(db);
    await db.exec(`insert into staff (email) values ('annina@example.com');`);
    const id = await intake(db, over);
    await asStaff(db);
    const dogId = (await one(db, `select import_intake($1) as d`, [id])).d;
    const dog = await one(db, `select birth_year, weight_kg::float as kg from dogs where id = $1`, [dogId]);
    assert.deepEqual([dog.birth_year, dog.kg], [year, kg], JSON.stringify(over));
  }
});

test("import_intake refuses a booking, an answered request, and an unknown id", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const b = await booking(db);
  const i = await intake(db);
  await asStaff(db);
  await rejects(db.query(`select import_intake($1)`, [b]), /non trovata/);
  await db.query(`select import_intake($1)`, [i]);
  await rejects(db.query(`select import_intake($1)`, [i]), /già gestita/);
  await rejects(db.query(`select import_intake(gen_random_uuid())`), /non trovata/);
});

// PGlite has one connection, so two calls at once cannot be run here: check that the lock is there.
test("import_booking and import_intake lock the request they are turning into records", async () => {
  const db = await fresh();
  for (const name of ["import_booking", "import_intake"]) {
    const { def } = await one(db, `select pg_get_functiondef(oid) as def from pg_proc where proname = $1`, [name]);
    assert.match(def, /not handled\s+for update/i, name);
  }
});

/* ---- decline_inbox: Annina says no ---------------------------------------------------------------- */

test("decline_inbox closes the request as declined and keeps the trimmed note", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await asStaff(db);
  await db.query(`select decline_inbox($1, $2)`, [id, "  In quei giorni siamo chiusi.  "]);
  assert.deepEqual({ ...(await one(db, `select handled, outcome, outcome_note from inbox where id = $1`, [id])) }, { handled: true, outcome: "declined", outcome_note: "In quei giorni siamo chiusi." });
  for (const t of ["owners", "dogs", "appointments"]) assert.equal((await one(db, `select count(*)::int as n from ${t}`)).n, 0, `${t}: declining creates nothing`);
});

test("decline_inbox: no note, an empty note or only spaces all mean NULL; a long note is cut to 500", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const ids = [await booking(db), await booking(db), await booking(db), await booking(db)];
  await asStaff(db);
  await db.query(`select decline_inbox($1)`, [ids[0]]);
  await db.query(`select decline_inbox($1, '')`, [ids[1]]);
  await db.query(`select decline_inbox($1, '   ')`, [ids[2]]);
  await db.query(`select decline_inbox($1, $2)`, [ids[3], `  ${"x".repeat(600)}  `]);
  const notes = (await db.query(`select id, outcome_note from inbox`)).rows;
  const note = (id) => notes.find((r) => r.id === id).outcome_note;
  assert.equal(note(ids[0]), null);
  assert.equal(note(ids[1]), null);
  assert.equal(note(ids[2]), null);
  assert.equal(note(ids[3]), "x".repeat(500));
});

test("decline_inbox works for a first-visit form too, and creates no consent", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await intake(db);
  await asStaff(db);
  await db.query(`select decline_inbox($1)`, [id]);
  assert.equal((await one(db, `select outcome from inbox where id = $1`, [id])).outcome, "declined");
  for (const t of ["owners", "dogs", "consents"]) assert.equal((await one(db, `select count(*)::int as n from ${t}`)).n, 0, `${t}: nothing created`);
});

test("decline_inbox refuses what is already answered (accepted, declined) and what does not exist", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const accepted = await booking(db);
  const declined = await booking(db);
  await asStaff(db);
  await db.query(`select import_booking($1)`, [accepted]);
  await db.query(`select decline_inbox($1, 'no')`, [declined]);
  await rejects(db.query(`select decline_inbox($1, 'troppo tardi')`, [accepted]), /già gestita/);
  await rejects(db.query(`select decline_inbox($1, 'ancora')`, [declined]), /già gestita/);
  await rejects(db.query(`select decline_inbox(gen_random_uuid())`), /non trovata/);
  const rows = (await db.query(`select id, outcome, outcome_note from inbox`)).rows;
  assert.equal(rows.find((r) => r.id === accepted).outcome, "accepted", "an accepted request stays accepted");
  assert.equal(rows.find((r) => r.id === declined).outcome_note, "no", "a declined one keeps its first note");
});

test("decline_inbox by someone who is not staff changes nothing", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await asStaff(db, "stranger@example.com");
  await rejects(db.query(`select decline_inbox($1, 'hacked')`, [id]), /non trovata/);
  await asService(db);
  assert.deepEqual({ ...(await one(db, `select handled, outcome from inbox where id = $1`, [id])) }, { handled: false, outcome: null });
});

test("a declined request no longer counts as open (what the public calendar reads to hold a slot)", async () => {
  // The edge function holds a slot for requests with `handled = false`. Declining must release it.
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  const open = () => one(db, `select count(*)::int as n from inbox where kind = 'booking' and handled = false and payload->>'slot' is not null`);
  assert.equal((await open()).n, 1);
  await asStaff(db);
  await db.query(`select decline_inbox($1)`, [id]);
  await asService(db);
  assert.equal((await open()).n, 0);
});

/* ---- create_dog: a dog added by hand --------------------------------------------------------------- */

const staffDb = async (email = "annina@example.com") => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  await asStaff(db, email);
  return db;
};

test("create_dog makes owner, dog and (optionally) a paper consent in one go", async () => {
  const db = await staffDb();
  const id = (await one(db, `select create_dog($1::jsonb, $2::jsonb, $3) as d`, [
    JSON.stringify({ name: "  Birillo ", breed: "Labrador", birth_year: "2019", weight_kg: "32.5", coat: "", health_notes: "cuore" }),
    JSON.stringify({ name: "Mario Rossi", phone: "333 1", email: "" }),
    "Mario Rossi",
  ])).d;
  const dog = await one(db, `select d.name, d.breed, d.birth_year, d.weight_kg::float as kg, d.coat, d.health_notes, o.name as owner, o.phone, o.email from dogs d join owners o on o.id = d.owner_id where d.id = $1`, [id]);
  assert.deepEqual({ ...dog }, { name: "Birillo", breed: "Labrador", birth_year: 2019, kg: 32.5, coat: null, health_notes: "cuore", owner: "Mario Rossi", phone: "333 1", email: null });
  assert.deepEqual({ ...(await one(db, `select signed_name, text_version, source from consents where dog_id = $1`, [id])) }, { signed_name: "Mario Rossi", text_version: "carta", source: "paper" });
});

test("create_dog: a dog without an owner is allowed; without a consent there is no consent row", async () => {
  const db = await staffDb();
  const id = (await one(db, `select create_dog('{"name":"Trovatello"}'::jsonb) as d`)).d;
  assert.equal((await one(db, `select owner_id from dogs where id = $1`, [id])).owner_id, null);
  assert.equal((await one(db, `select count(*)::int as n from consents`)).n, 0);
  assert.equal((await one(db, `select count(*)::int as n from owners`)).n, 0);
});

test("create_dog refuses a missing name, and a phone with no owner name, leaving nothing behind", async () => {
  const db = await staffDb();
  await rejects(db.query(`select create_dog('{"name":"  "}'::jsonb)`), /bisogno di un nome/);
  await rejects(db.query(`select create_dog('{"name":"X"}'::jsonb, '{"phone":"333"}'::jsonb)`), /nome del proprietario/);
  await rejects(db.query(`select create_dog('{"name":"X","birth_year":"1800"}'::jsonb, '{"name":"O"}'::jsonb)`), /check|violates/i);
  for (const t of ["owners", "dogs", "consents"]) assert.equal((await one(db, `select count(*)::int as n from ${t}`)).n, 0, `${t}: all-or-nothing`);
});

test("create_dog ignores columns it was not told about (no id, owner_id or created_at injection)", async () => {
  const db = await staffDb();
  const evil = "00000000-0000-0000-0000-000000000001";
  const id = (await one(db, `select create_dog($1::jsonb) as d`, [JSON.stringify({ name: "X", id: evil, owner_id: evil, created_at: "2000-01-01" })])).d;
  assert.notEqual(id, evil);
  assert.ok((await one(db, `select created_at > '2020-01-01' as ok from dogs where id = $1`, [id])).ok);
});

test("create_dog needs staff", async () => {
  const db = await staffDb("stranger@example.com");
  await rejects(db.query(`select create_dog('{"name":"X"}'::jsonb)`), /row-level security/i);
  await asAnon(db);
  await rejects(db.query(`select create_dog('{"name":"X"}'::jsonb)`), /permission denied/i);
});

/* ---- rotate_ics_token: replace a leaked calendar link ------------------------------------------------ */

test("rotate_ics_token returns a new 48-hex token, stores it, and invalidates the old one", async () => {
  const db = await staffDb();
  const before = (await one(db, `select ics_token from settings`)).ics_token;
  const after = (await one(db, `select rotate_ics_token() as t`)).t;
  assert.match(after, /^[0-9a-f]{48}$/);
  assert.notEqual(after, before);
  assert.equal((await one(db, `select ics_token from settings`)).ics_token, after);
});

test("rotate_ics_token by a non-staff user changes nothing", async () => {
  const db = await staffDb("stranger@example.com");
  await rejects(db.query(`select rotate_ics_token()`), /non trovate/);
  await asService(db);
  assert.match((await one(db, `select ics_token from settings`)).ics_token, /^[0-9a-f]{48}$/);
});

test("staff can move an appointment, and the duration limits still hold", async () => {
  const db = await staffDb();
  const a = await one(db, `insert into appointments (title, starts_at, duration_min) values ('x', '2026-11-10T09:00:00Z', 60) returning id`);
  await db.query(`update appointments set starts_at = '2026-11-11T10:00:00Z', duration_min = 90, notes = 'spostato' where id = $1`, [a.id]);
  assert.equal((await one(db, `select duration_min from appointments where id = $1`, [a.id])).duration_min, 90);
  await rejects(db.query(`update appointments set duration_min = 5 where id = $1`, [a.id]), /check|violates/i);
});

/* ---- emails: a record of what was sent ---------------------------------------------------------------- */

const emailRow = (db, inboxId, over = {}) => one(db,
  `insert into emails (inbox_id, kind, to_email, subject, body_text, status, error) values ($1, $2, 'a@b.it', 's', 't', $3, $4) returning id`,
  [inboxId, over.kind ?? "accepted", over.status ?? "sent", over.error ?? null]);

test("emails: staff see them, the public and strangers do not, nobody outside staff can write", async () => {
  const db = await fresh();
  await asService(db);
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  const id = await booking(db);
  await emailRow(db, id);
  await asStaff(db);
  assert.equal((await db.query(`select * from emails`)).rows.length, 1);
  await asStaff(db, "stranger@example.com");
  assert.equal((await db.query(`select * from emails`)).rows.length, 0);
  await rejects(db.query(`insert into emails (inbox_id, kind, to_email, subject, body_text, status) values ($1, 'accepted', 'x@y.it', 's', 't', 'sent')`, [id]), /row-level security/i);
  await asAnon(db);
  await rejects(db.query(`select * from emails`), /permission denied/i);
});

test("emails: one SENT email per request and kind (a double click cannot mail twice); failures can repeat; both kinds can exist", async () => {
  const db = await fresh();
  await asService(db);
  const id = await booking(db);
  await emailRow(db, id);
  await rejects(emailRow(db, id), /duplicate|unique/i);
  await emailRow(db, id, { kind: "declined" });
  await emailRow(db, id, { status: "failed", error: "boom" });
  await emailRow(db, id, { status: "failed", error: "boom again" });
  assert.equal((await one(db, `select count(*)::int as n from emails where status = 'failed'`)).n, 2);
});

test("emails: constraints (kind, status, 500-char error) and cascade with the request", async () => {
  const db = await fresh();
  await asService(db);
  const id = await booking(db);
  await rejects(emailRow(db, id, { kind: "reminder" }), /check|violates/i);
  await rejects(emailRow(db, id, { status: "queued" }), /check|violates/i);
  await rejects(emailRow(db, id, { status: "failed", error: "x".repeat(501) }), /check|violates/i);
  await emailRow(db, id);
  await db.query(`delete from inbox where id = $1`, [id]);
  assert.equal((await one(db, `select count(*)::int as n from emails`)).n, 0, "no orphan emails");
});


/* ---- prices and contacts: the only public data -------------------------------------------- */

test("anon can read exactly two tables, and only the listed columns", async () => {
  for (const supabaseLike of [false, true]) {
    const db = await fresh({ supabaseLike });
    const readable = (await db.query(`select c.relname || '.' || a.attname as col from pg_class c join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and has_column_privilege('anon', c.oid, a.attnum, 'SELECT') order by 1`)).rows.map((r) => r.col);
    assert.deepEqual(readable, ["contatti.email", "contatti.indirizzo", "contatti.instagram", "contatti.maps", "contatti.orari", "contatti.telefono", "contatti.whatsapp",
      "listino.esempio", "listino.ordine", "listino.prezzo_cents", "listino.taglia", "listino.visibile"]);
  }
});

test("anon sees only visible prices and the contacts, and writes neither", async () => {
  const db = await fresh({ supabaseLike: true });
  await asService(db);
  assert.equal((await one(db, `select count(*)::int as n from listino`)).n, 0, "no invented price is seeded");
  await db.exec(`insert into staff (email) values ('annina@example.com');`);
  await asStaff(db);
  await db.exec(`insert into listino (taglia, prezzo_cents, visibile) values ('Piccola', 3000, true), ('Segreta', 1, false);
    update contatti set whatsapp = '393331234567'`);
  assert.equal((await db.query(`select * from listino`)).rows.length, 2, "staff sees the hidden one too");
  await asAnon(db);
  assert.deepEqual((await db.query(`select taglia, esempio, prezzo_cents from listino where visibile order by ordine, taglia`)).rows, [{ taglia: "Piccola", esempio: null, prezzo_cents: 3000 }]);
  assert.equal((await db.query(`select taglia from listino`)).rows.length, 1, "hidden rows stay hidden without a filter");
  assert.equal((await one(db, `select whatsapp from contatti`)).whatsapp, "393331234567");
  for (const sql of [`insert into listino (taglia) values ('x')`, `update listino set prezzo_cents = 1`, `delete from listino`,
    `insert into contatti (id) values (true)`, `update contatti set whatsapp = null`, `delete from contatti`]) await rejects(db.query(sql), /permission denied/i);
  await asStaff(db, "stranger@example.com");
  assert.equal((await db.query(`update listino set prezzo_cents = 1 returning *`)).rows.length, 0, "a stranger with an account changes nothing");
  assert.equal((await db.query(`update contatti set whatsapp = null returning *`)).rows.length, 0);
});

test("the database refuses the same contacts and prices the app refuses", async () => {
  const db = await fresh();
  for (const [col, v] of [["whatsapp", "333 1234567"], ["telefono", "chiamami"], ["email", "a@b"], ["indirizzo", " "], ["orari", ""],
    ["maps", "javascript:alert(1)"], ["maps", "https://evil.example/maps"], ["instagram", "https://evil.example/x"]]) {
    await rejects(db.query(`update contatti set ${col} = $1`, [v]), /check|violates/i);
  }
  await rejects(db.query(`insert into contatti (id) values (false)`), /check|violates/i);
  await rejects(db.query(`insert into listino (taglia) values (' ')`), /check|violates/i);
  await rejects(db.query(`insert into listino (taglia, prezzo_cents) values ('x', -1)`), /check|violates/i);
  // …and accepts what the shared rules normalise.
  const c = checkContacts({ whatsapp: "333 123 4567", telefono: "0461 123456", email: "ciao@example.com", indirizzo: "Via Prova 1", orari: "lun–ven",
    maps: "https://maps.app.goo.gl/AbC123", instagram: "@bau.bau" });
  assert.ok(c.ok);
  for (const [k, v] of Object.entries(c.value)) await db.query(`update contatti set ${k} = $1`, [v]);
});
