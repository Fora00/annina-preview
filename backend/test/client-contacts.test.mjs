// Correcting a client's phone or email on a request.
import test from "node:test";
import assert from "node:assert/strict";
import { correctContacts, correctedContacts, contactsOf } from "../supabase/functions/_shared/client-contacts.ts";

const booking = { nome: "Giulia", telefono: "333 111", email: "g@example.com", cane: "Pepe" };

test("a correction replaces the contact and keeps what the client wrote; nothing else changes", () => {
  const p = correctContacts("booking", booking, { phone: " 333 1234567 ", email: "g@example.com" });
  assert.deepEqual(p, { ...booking, telefono: "333 1234567", contatto_originale_telefono: "333 111" });
  assert.deepEqual(correctedContacts("booking", p), { phone: "333 1234567" });
  assert.equal(booking.telefono, "333 111", "the input is not modified");
});
test("correcting twice keeps the FIRST value; putting it back clears the mark", () => {
  const once = correctContacts("booking", { ...booking, telefono: "333 1112223" }, { phone: "333 1234567", email: "g@example.com" });
  const twice = correctContacts("booking", once, { phone: "333 7654321", email: "g@example.com" });
  assert.equal(twice.contatto_originale_telefono, "333 1112223");
  const back = correctContacts("booking", twice, { phone: "333 1112223", email: "g@example.com" });
  assert.deepEqual(correctedContacts("booking", back), {});
});
test("the first-visit form uses its own fields, and an email can be removed", () => {
  const p = correctContacts("intake", { owner_phone: "333 1234567", owner_email: "x@example.com" }, { phone: "333 1234567", email: "" });
  assert.deepEqual(contactsOf("intake", p), { phone: "333 1234567", email: "" });
  assert.deepEqual(correctedContacts("intake", p), { email: null });
});
test("what cannot be right is refused, and so is leaving no contact at all", () => {
  for (const c of [{ phone: "", email: "" }, { phone: "12", email: "" }, { phone: "ore pasti", email: "" }, { phone: "333 1234567", email: "giulia" }])
    assert.throws(() => correctContacts("booking", booking, c), /Lascia almeno|Controlla/);
});
