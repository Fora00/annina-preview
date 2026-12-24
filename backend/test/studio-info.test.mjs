// The rules for prices and contacts, shared by the app, the mock and the site build.
import test from "node:test";
import assert from "node:assert/strict";
import { checkContact, checkContacts, checkListino, parsePrice, showPrice } from "../supabase/functions/_shared/studio-info.ts";

const value = (name, raw) => { const r = checkContact(name, raw); return r.ok ? r.value : "REFUSED"; };

test("WhatsApp: however she writes an Italian mobile, one stored form; foreign numbers need the +", () => {
  for (const v of ["333 123 4567", "3331234567", "+39 333 1234567", "0039 333.123.4567", "393331234567"]) assert.equal(value("whatsapp", v), "393331234567", v);
  assert.equal(value("whatsapp", "+43 660 1234567"), "436601234567");
  for (const v of ["0461 123456", "12", "wa.me/39333", "333 123 4567 ore pasti"]) assert.equal(value("whatsapp", v), "REFUSED", v);
});

test("empty or blank means not shown", () => {
  const r = checkContacts({ whatsapp: "", telefono: "  ", email: null });
  assert.ok(r.ok && Object.values(r.value).every((v) => v === null));
});

test("links: only Google Maps and Instagram, nothing executable", () => {
  assert.equal(value("maps", "https://maps.app.goo.gl/AbC?g_st=ic"), "https://maps.app.goo.gl/AbC?g_st=ic");
  assert.equal(value("maps", "https://www.google.com/maps/place/X"), "https://www.google.com/maps/place/X");
  for (const v of ["javascript:alert(1)", "http://maps.app.goo.gl/x", "https://evil.example/google.com/maps", 'https://maps.app.goo.gl/"onclick']) assert.equal(value("maps", v), "REFUSED", v);
  for (const v of ["@bau.bau", "bau.bau", "https://www.instagram.com/bau.bau/?igsh=1", "instagram.com/bau.bau"]) assert.equal(value("instagram", v), "https://www.instagram.com/bau.bau/", v);
  assert.equal(value("instagram", "https://evil.example/bau"), "REFUSED");
  assert.equal(value("email", 'a@b.it?bcc=x@y.it'), "REFUSED");
});

test("prices: what she types and what the site shows", () => {
  for (const [raw, cents, shown] of [["30", 3000, "da 30 €"], ["32,5", 3250, "da 32,50 €"], ["€ 30.00", 3000, "da 30 €"], ["", null, "su richiesta"]]) {
    const r = parsePrice(raw);
    assert.ok(r.ok); assert.equal(r.value, cents); assert.equal(showPrice(r.value), shown);
  }
  for (const raw of ["trenta", "-3", "1.234,00", "30-40"]) assert.equal(parsePrice(raw).ok, false, raw);
  assert.equal(checkListino({ taglia: " ", esempio: null, prezzo_cents: 1, ordine: 0, visibile: true }).ok, false);
});
