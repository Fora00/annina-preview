import test from "node:test";
import assert from "node:assert/strict";
import { composeEmail, escapeHtml, oneLine, recipientOf, resendPayload, summaryOf } from "../supabase/functions/_shared/email.ts";
import { buildInvite } from "../supabase/functions/_shared/ics-feed.ts";
import { CONSENT_TEXTS, CONSENT_VERSION } from "../supabase/functions/_shared/consent.ts";

const studio = { name: "BauBau Barber", timezone: "Europe/Rome" };
const booking = { nome: "Giulia Rossi", telefono: "333 123 4567", email: "giulia@example.com", cane: "Fido", razza: "Shiba Inu", razza_id: "shiba-inu", servizio: "Bagno", messaggio: "Ha paura del phon", slot: "2026-11-10T09:00:00.000Z" };
const intake = { owner_name: "Carla Blu", owner_phone: "333 9", owner_email: "carla@example.com", dog_name: "Rex", breed: "Beagle", health_notes: "pelle sensibile", signed_name: "Carla Blu", consent: "on", consent_version: CONSENT_VERSION };
const ctx = (over = {}) => ({ kind: "accepted", inboxId: "inbox-1", inboxKind: "booking", payload: booking, createdAt: "2026-11-05T10:00:00Z", appointment: { startsAt: "2026-11-10T09:00:00.000Z", durationMin: 90 }, studio, ...over });

test("accepted booking with a time: confirms date, time (Rome), length; attaches a calendar file", () => {
  const e = composeEmail(ctx());
  assert.equal(e.to, "giulia@example.com");
  assert.match(e.subject, /^Confermato: Fido da BauBau Barber, mar 10 nov alle 10:00$/);
  assert.match(e.text, /^Ciao Giulia,/);
  assert.match(e.text, /martedì 10 novembre 2026 alle 10:00 \(tempo previsto: circa 1 h 30\)/);
  assert.equal(e.ics.filename, "appuntamento.ics");
  assert.match(e.ics.content, /DTSTART:20261110T090000Z/);
  assert.match(e.ics.content, /DTEND:20261110T103000Z/);
  assert.match(e.ics.content, /METHOD:PUBLISH/);
  assert.match(e.ics.content, /UID:inbox-1@baubaubarber/);
  assert.ok(!e.ics.content.includes("REFRESH-INTERVAL"), "an attachment is not a subscription");
});

test("the summary repeats what the client wrote, in order, and nothing else (no internal ids, no slot code)", () => {
  const e = composeEmail(ctx());
  assert.match(e.text, /- Nome: Giulia Rossi\n- Telefono: 333 123 4567\n- Email: giulia@example.com\n- Cane: Fido\n- Razza: Shiba Inu\n- Servizio: Bagno\n- Messaggio: Ha paura del phon/);
  assert.ok(!/shiba-inu|razza_id|slot|2026-11-10T/.test(e.text.split("Ti aspettiamo")[0] + e.text.split("Quello che ci hai scritto")[1]));
});

test("accepted without a time: says we will write to fix it, and attaches NO calendar file", () => {
  const e = composeEmail(ctx({ appointment: null }));
  assert.match(e.subject, /^Richiesta accettata: Fido/);
  assert.match(e.text, /fissare giorno e ora/);
  assert.equal(e.ics, null);
});

test("accepted first-visit form: the consent is repeated with who, when, version AND the exact words signed", () => {
  const e = composeEmail(ctx({ inboxKind: "intake", payload: intake, appointment: null }));
  assert.equal(e.to, "carla@example.com");
  assert.match(e.text, /Consenso firmato da Carla Blu il 5 novembre 2026 alle ore 11:00 \(versione bozza-2026-11-05\)/);
  for (const p of CONSENT_TEXTS[CONSENT_VERSION]) assert.ok(e.text.includes(p) && e.html.includes(escapeHtml(p)), p.slice(0, 30));
  assert.match(e.text, /Salute: pelle sensibile/);
});

test("a consent version whose text is gone says so instead of inventing words", () => {
  const e = composeEmail(ctx({ inboxKind: "intake", payload: { ...intake, consent_version: "vecchia-1999" }, appointment: null }));
  assert.match(e.text, /versione vecchia-1999/);
  assert.match(e.text, /il testo di questa versione non è più disponibile/);
});

test("a booking has no consent block (nobody signed anything)", () => {
  assert.ok(!/Consenso/.test(composeEmail(ctx()).text));
});

test("declined: polite, carries her note as written, no summary, no calendar file", () => {
  const e = composeEmail(ctx({ kind: "declined", note: "In quei giorni siamo chiusi: scrivimi per un'altra data." }));
  assert.match(e.subject, /^Sulla tua richiesta per Fido$/);
  assert.match(e.text, /purtroppo non riusciamo a confermare la richiesta per Fido/);
  assert.match(e.text, /In quei giorni siamo chiusi: scrivimi per un'altra data\./);
  assert.ok(!e.text.includes("Quello che ci hai scritto") && !e.text.includes("333 123"), "a refusal does not echo the client's data back");
  assert.equal(e.ics, null);
  assert.ok(!composeEmail(ctx({ kind: "declined" })).text.includes("undefined"));
});

test("no usable address → null (the app then offers WhatsApp)", () => {
  for (const bad of ["", "   ", "nonunemail", "a@b", "x y@z.it", "<a@b.it>"]) assert.equal(composeEmail(ctx({ payload: { ...booking, email: bad } })), null, JSON.stringify(bad));
  assert.equal(recipientOf({ owner_email: "ok@example.com" }), "ok@example.com");
  assert.equal(recipientOf({}), null);
});

test("visitor text is escaped in the HTML: markup, quotes and ampersands cannot become tags", () => {
  const evil = `<img src=x onerror="alert(1)"> & 'q'`;
  const e = composeEmail(ctx({ payload: { ...booking, nome: evil, cane: evil, messaggio: evil } }));
  assert.ok(!/<img/i.test(e.html), "no raw tag");
  assert.ok(e.html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;q&#39;"));
  assert.equal(escapeHtml(`<>&"'`), "&lt;&gt;&amp;&quot;&#39;");
});

test("the subject cannot be used to inject headers (line breaks in a name or dog)", () => {
  const e = composeEmail(ctx({ payload: { ...booking, cane: "Fido\r\nBcc: spy@evil.test" } }));
  assert.ok(!/[\r\n]/.test(e.subject), JSON.stringify(e.subject));
  assert.equal(oneLine("a\r\nb c\td"), "a b c d");
  const sent = resendPayload(e, { from: "BauBau <ciao@baubau.example>" });
  assert.ok(!/[\r\n]/.test(sent.subject));
});

test("an invitation to a name with commas and semicolons is escaped in the calendar file", () => {
  const e = composeEmail(ctx({ payload: { ...booking, cane: "Rex; il grande, davvero" } }));
  assert.match(e.ics.content, /SUMMARY:BauBau Barber · Rex\\; il grande\\, davvero/);
});

test("studio address and phone appear when known, and the address becomes the event location", () => {
  const e = composeEmail(ctx({ studio: { ...studio, address: "Via Roma 1, Trento", phone: "0461 000000" } }));
  assert.match(e.text, /Telefono: 0461 000000/);
  assert.match(e.text, /Dove siamo: Via Roma 1, Trento/);
  assert.match(e.ics.content, /LOCATION:Via Roma 1\\, Trento/);
});

test("times follow the STUDIO's zone, also across the daylight-saving change", () => {
  // 29 March 2026 is when clocks go forward: 01:30 UTC is 03:30 in Rome (CEST), 00:30 UTC is 01:30 (CET).
  assert.match(composeEmail(ctx({ appointment: { startsAt: "2026-03-29T01:30:00Z", durationMin: 60 } })).text, /domenica 29 marzo 2026 alle 03:30/);
  assert.match(composeEmail(ctx({ appointment: { startsAt: "2026-03-29T00:30:00Z", durationMin: 60 } })).text, /alle 01:30/);
});

test("summaryOf skips empty fields and knows both forms", () => {
  assert.deepEqual(summaryOf("booking", { nome: "A", telefono: " ", cane: "B", website: "spam" }), [["Nome", "A"], ["Cane", "B"]]);
  assert.deepEqual(summaryOf("intake", { owner_name: "A", consent: "on", signed_name: "A" }), [["Proprietario", "A"]]);
});

test("resendPayload: shape of the HTTP API request, calendar file base64-encoded (UTF-8 safe)", () => {
  const e = composeEmail(ctx({ payload: { ...booking, cane: "Pìccolo" } }));
  const body = resendPayload(e, { from: "BauBau <ciao@baubau.example>", replyTo: "annina@example.com" });
  assert.deepEqual(body.to, ["giulia@example.com"]);
  assert.equal(body.from, "BauBau <ciao@baubau.example>");
  assert.equal(body.reply_to, "annina@example.com");
  assert.equal(body.attachments.length, 1);
  assert.equal(Buffer.from(body.attachments[0].content, "base64").toString("utf8"), e.ics.content);
  assert.ok(Buffer.from(body.attachments[0].content, "base64").toString("utf8").includes("Pìccolo"));
  const plain = resendPayload(composeEmail(ctx({ appointment: null })), { from: "x@y.it" });
  assert.ok(!("attachments" in plain) && !("reply_to" in plain));
});

test("buildInvite: one event, CRLF, folded, stable uid", () => {
  const ics = buildInvite({ uid: "u1", title: "T", starts_at: "2026-11-10T09:00:00Z", duration_min: 30 }, { productName: "P", host: "h", stamp: new Date("2026-11-05T10:00:00Z") });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 1);
  assert.match(ics, /UID:u1@h\r\n/);
  assert.ok(!/[^\r]\n/.test(ics));
});

test("the same confirmation composed twice is the same message (a double send can be recognised)", async () => {
  const c = { kind: "accepted", inboxId: "00000000-0000-4000-8000-000000000001", inboxKind: "booking", createdAt: "2026-11-02T08:00:00Z",
    payload: { nome: "Giulia", cane: "Fido", email: "giulia@example.com" }, appointment: { startsAt: "2026-11-10T09:00:00Z", durationMin: 90 },
    studio: { name: "BauBau Barber", timezone: "Europe/Rome" } };
  const first = composeEmail(c);
  await new Promise((r) => setTimeout(r, 1100)); // the calendar stamp has a one-second grain
  assert.deepEqual(composeEmail(c), first);
});
