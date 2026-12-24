// The browser tests only ever run against the mock, so here the mock and the real migrations get
// the same input and must agree: what is refused, with which sentence, and what is left empty.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { createBackend } from "../mock/backend.mjs";
import { dbMessage, likeTerm, REFUSED } from "../../app/src/lib/data-errors.ts";
import { onceInFlight } from "../../app/src/lib/data-once.ts";

async function database() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create schema auth; create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
    create role anon; create role authenticated; create role service_role;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), "utf8"));
  return db;
}

/** The mock behind its own HTTP handler, with nothing written to disk. */
function mock() {
  let state;
  const backend = createBackend({
    createStore: (_file, seed) => ((state = seed()), { state, save() {} }),
    sendJson: (res, status, body) => Object.assign(res, { status, body }),
    readBody: async (req) => req.body,
    redirect: (res, to) => Object.assign(res, { status: 303, to }),
  });
  const send = async (method, path, body) => {
    const res = {};
    await backend.handle({ method, body }, res, new URL(path, "http://mock"));
    return res;
  };
  const call = async (name, ...args) => {
    const res = await send("POST", `/__mock/rpc/${name}`, JSON.stringify({ args }));
    if (res.status !== 200) throw new Error(res.body.error);
    return res.body.result;
  };
  return { state, send, call };
}

const refusedBySql = async (db, sql, params, sentence) =>
  assert.rejects(db.query(sql, params), (e) => dbMessage(e.message) === sentence);

test("what the database refuses, the mock refuses too, with the sentence she reads", async () => {
  const db = await database();
  const { state, call } = mock();
  const dog = state.dogs[0].id;
  const id = (await db.query("insert into dogs (name) values ('Fido') returning id")).rows[0].id;

  for (const [patch, column, sentence] of [[{ birth_year: 1900 }, "birth_year", REFUSED.year], [{ weight_kg: 0 }, "weight_kg", REFUSED.weight]]) {
    await refusedBySql(db, `update dogs set ${column} = $1 where id = $2`, [patch[column], id], sentence);
    await assert.rejects(call("saveDog", dog, patch, {}), { message: sentence });
  }
  await refusedBySql(db, "insert into appointments (title, starts_at, duration_min) values ('x', now(), 10)", [], REFUSED.duration);
  await assert.rejects(call("createAppointment", dog, "2027-01-05T09:00:00.000Z", 10, null), { message: REFUSED.duration });
  await refusedBySql(db, "insert into visits (dog_id, price_eur) values ($1, -1)", [id], REFUSED.price);
  await assert.rejects(call("addVisit", dog, { visited_on: "2027-01-05", price_eur: -1 }), { message: REFUSED.price });
  await refusedBySql(db, "insert into visits (dog_id, price_eur) values ($1, 10000)", [id], REFUSED.number);
  await assert.rejects(call("addVisit", dog, { visited_on: "2027-01-05", price_eur: 10000 }), { message: REFUSED.number });
});

test("a typo in the year or weight of a first-visit form leaves the field empty, it does not block the import", async () => {
  const db = await database();
  const { state, call } = mock();
  const payload = { owner_name: "A", owner_phone: "333", owner_email: "a@example.com", dog_name: "Rex", birth_year: "1900", weight_kg: "0", signed_name: "A", consent_version: "v" };

  const row = (await db.query("insert into inbox (kind, payload) values ('intake', $1) returning id", [JSON.stringify(payload)])).rows[0];
  const dogId = (await db.query("select import_intake($1) as id", [row.id])).rows[0].id;
  const real = (await db.query("select birth_year, weight_kg from dogs where id = $1", [dogId])).rows[0];
  assert.deepEqual(real, { birth_year: null, weight_kg: null });

  state.inbox.push({ id: "i1", kind: "intake", payload, handled: false, created_at: new Date().toISOString() });
  const made = await call("getDog", await call("importIntake", "i1"));
  assert.deepEqual({ birth_year: made.dog.birth_year, weight_kg: made.dog.weight_kg }, real);
});

test("searching a name with brackets, commas or % finds that dog, literally", async () => {
  const db = await database();
  const { state, call } = mock();
  const name = "Luna (Rossi, 100%_)";
  await db.query("insert into dogs (name) values ($1), ('Luna Rossi 1000')", [name]);
  state.dogs[0].name = name;
  const found = (await db.query("select name from dogs where name ilike $1", [likeTerm("(rossi, 100%_")])).rows;
  assert.deepEqual(found, [{ name }]);
  assert.deepEqual((await call("listDogs", "(rossi, 100%_")).map((d) => d.name), [name]);
});

test("a phone or email for a dog with no owner is refused, not silently dropped", async () => {
  const { call } = mock();
  const id = await call("createDog", { name: "Solo" }, {}, null);
  await assert.rejects(call("saveDog", id, { breed: "Beagle" }, { phone: "333 000", email: null }), { message: REFUSED.ownerName });
  assert.equal((await call("getDog", id)).dog.breed, null, "all or nothing");
  await call("saveDog", id, { breed: "Beagle" }, { phone: null, email: null });
});

test("the same form sent twice is thanked; a second dog for that time is told it is taken, not thanked", async () => {
  const { state, send } = mock();
  const days = (await send("GET", `/functions/v1/availability?from=${iso(3)}&to=${iso(40)}`)).body.days;
  const form = (cane) => new URLSearchParams({ nome: "A", telefono: "333", email: "a@example.com", cane, slot: Object.values(days)[0][0].s }).toString();
  for (const cane of ["Uno", "Uno", "Due"]) await send("POST", "/functions/v1/request", form(cane));
  // "Due" asks for a time "Uno" is already holding.
  assert.deepEqual(state.inbox.map((r) => r.payload.cane), ["Uno"]);
  assert.equal((await send("POST", "/functions/v1/request", form("Due"))).to, "/prenota/#orario");
  assert.equal((await send("POST", "/functions/v1/request", form("Uno"))).to, "/grazie/");
});
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("a double tap writes once; after an answer or a failure the next tap is a new request", async () => {
  let writes = 0, reads = 0, fail = false;
  const api = onceInFlight({
    addThing: async (x) => { writes++; if (fail) throw new Error("no"); return x; },
    listThings: async () => ++reads,
  });
  await Promise.all([api.addThing(1), api.addThing(1), api.addThing(2)]);
  assert.equal(writes, 2);
  fail = true;
  await assert.rejects(api.addThing(1));
  fail = false;
  await api.addThing(1);
  assert.equal(writes, 4);
  await Promise.all([api.listThings(), api.listThings()]);
  assert.equal(reads, 2);
});
