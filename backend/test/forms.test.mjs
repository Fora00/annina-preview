// What the public forms accept. These run the SAME validate() the edge functions
// and the mock backend use, so a pass here is a pass there.
import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "../supabase/functions/_shared/validate.ts";
import { intakeCheck, intakeFields, requestCheck, requestFields, sameRequest } from "../supabase/functions/_shared/specs.ts";

const form = (obj) => (name) => obj[name];
const intake = (over = {}) => ({
  owner_name: "Giulia Verdi", owner_phone: "333 555 6666", owner_email: "giulia@example.com", dog_name: "Rex",
  signed_name: "Giulia Verdi", consent: "on", consent_version: "bozza-2026-11-05", ...over,
});
const verdict = (obj) => validate(form(obj), intakeFields, intakeCheck).result;

test("intake: a complete, ticked form is accepted", () => {
  assert.equal(verdict(intake()), "ok");
});

test("intake: consent must be exactly the ticked checkbox's value", () => {
  // An unticked box sends nothing; a hand-made request could send anything. Only "on" counts.
  assert.equal(verdict(intake({ consent: undefined })), "invalid", "box not ticked");
  for (const forged of ["off", "yes", "true", "1", "ON", " on "]) {
    const result = verdict(intake({ consent: forged }));
    // " on " is trimmed to "on" by validate(); everything else must be refused.
    assert.equal(result, forged.trim() === "on" ? "ok" : "invalid", `consent=${JSON.stringify(forged)}`);
  }
});

test("intake: every required field is required", () => {
  for (const field of ["owner_name", "owner_phone", "dog_name", "signed_name", "consent", "consent_version"]) {
    assert.equal(verdict(intake({ [field]: "" })), "invalid", field);
  }
  assert.equal(verdict(intake({ breed: "", coat: "", allergies: "" })), "ok", "optional fields may be empty");
});

test("intake: a signature with no name is not a consent", () => {
  assert.equal(verdict(intake({ signed_name: "   " })), "invalid");
});

test("honeypot: a filled hidden field is reported as spam, whatever else is wrong", () => {
  assert.equal(verdict(intake({ website: "http://spam" })), "spam");
  assert.equal(verdict(intake({ website: "x", owner_name: "" })), "spam");
});

test("unknown fields are dropped, never stored", () => {
  const out = validate(form(intake({ is_admin: "true", inbox_id: "1" })), intakeFields, intakeCheck);
  assert.equal(out.result, "ok");
  assert.deepEqual(Object.keys(out.values).filter((k) => !(k in intakeFields)), []);
});

test("values are trimmed and cut to their maximum length", () => {
  const out = validate(form(intake({ health_notes: "x".repeat(5000), owner_name: "  Anna  " })), intakeFields, intakeCheck);
  assert.equal(out.values.health_notes.length, intakeFields.health_notes.max);
  assert.equal(out.values.owner_name, "Anna");
});

test("booking request: needs name, phone and dog; the slot is optional but must look like an instant", () => {
  const ok = (o) => validate(form({ nome: "A", telefono: "1", cane: "C", email: "a@example.com", ...o }), requestFields, requestCheck).result;
  assert.equal(ok({}), "ok");
  assert.equal(ok({ slot: "2026-11-10T09:00:00.000Z" }), "ok");
  assert.equal(ok({ slot: "nonsense" }), "invalid");
  assert.equal(ok({ slot: "2026-99-99T99:99:99Z" }), "invalid", "right shape, no such instant");
  for (const missing of ["nome", "telefono", "cane"]) assert.equal(ok({ [missing]: "" }), "invalid", missing);
});

test("email: when there is one it must look like an address (both forms)", () => {
  const good = ["a@b.it", "giulia.verdi+cani@example.com", "x@sub.domain.co.uk"];
  const bad = ["giulia", "giulia@", "@example.com", "giulia@example", "giulia@@example.com", "gi ulia@example.com", "a@b.c", "a@b.it, c@d.it", "a@b.it\nBcc: x@y.it"];
  const booking = (email) => validate(form({ nome: "A", telefono: "1", cane: "C", email }), requestFields, requestCheck).result;
  const scheda = (owner_email) => verdict(intake({ owner_email }));
  for (const e of good) { assert.equal(booking(e), "ok", `booking ${e}`); assert.equal(scheda(e), "ok", `intake ${e}`); }
  for (const e of bad) { assert.equal(booking(e), "invalid", `booking ${JSON.stringify(e)}`); assert.equal(scheda(e), "invalid", `intake ${JSON.stringify(e)}`); }
});

test("booking request: the breed id is optional, and only a well-formed id passes", () => {
  const base = { nome: "A", telefono: "1", cane: "C", email: "a@example.com" };
  const ok = (o) => validate(form({ ...base, ...o }), requestFields, requestCheck).result;
  assert.equal(ok({}), "ok", "no breed given: the default duration applies");
  assert.equal(ok({ razza_id: "" }), "ok", "\"other breed\" is an empty id");
  assert.equal(ok({ razza_id: "shiba-inu" }), "ok");
  for (const id of ["Shiba", "shiba inu", "shiba_inu", "../etc", "<b>", "shiba\ninu"]) assert.equal(ok({ razza_id: id }), "invalid", `id ${JSON.stringify(id)}`);
  const long = validate(form({ ...base, razza_id: "x".repeat(60) }), requestFields, requestCheck);
  assert.equal(long.values.razza_id.length, 40, "like every field, an over-long id is cut to its maximum, not stored whole");
  const out = validate(form({ ...base, durata: "5", taglia: "small", servizio_id: "bagno" }), requestFields, requestCheck);
  for (const dropped of ["durata", "taglia", "servizio_id"]) assert.equal(dropped in out.values, false, `${dropped} is not a field any more: dropped`);
});

test("the email may be left empty on both forms", () => {
  assert.equal(validate(form({ nome: "A", telefono: "1", cane: "C", email: "" }), requestFields, requestCheck).result, "ok");
  assert.equal(verdict(intake({ owner_email: "" })), "ok");
});

test("sameRequest: a repeat is the same dog and person; without an email the phone decides", () => {
  const a = { email: "G@x.it", telefono: "333 123", cane: "Pepe" };
  assert.ok(sameRequest(a, { ...a, email: "g@x.it", cane: "pepe" }));
  assert.ok(sameRequest({ ...a, email: "" }, { ...a, telefono: "333123" }));
  for (const other of [{ ...a, cane: "Luna" }, { ...a, email: "b@x.it" }, { ...a, email: "", telefono: "444" }, { cane: "Pepe" }]) assert.ok(!sameRequest(a, other));
  assert.ok(!sameRequest({ cane: "Pepe" }, { cane: "Pepe" }), "no contact at all is never the same person");
});

test("a browser's CRLF does not eat the end of a message at maxlength", () => {
  // What a textarea with maxlength=10 sends for "1234\n67890": the break travels as two characters.
  const raw = { messaggio: "1234\r\n67890" };
  assert.deepEqual(validate((name) => raw[name], { messaggio: { required: true, max: 10 } }), {
    result: "ok",
    values: { messaggio: "1234\n67890" },
  });
});
