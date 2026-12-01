import test from "node:test";
import assert from "node:assert/strict";
import { buildFeed, icsEscape, icsFold, icsUtc, appointmentSummary } from "../supabase/functions/_shared/ics-feed.ts";

const opts = { calendarName: "BauBau Barber", productName: "BauBau//App", host: "baubau", timezone: "Europe/Rome", stamp: new Date("2026-11-05T10:00:00Z") };
const row = (over = {}) => ({ id: "a1", title: "Birillo", starts_at: "2026-11-10T09:00:00.000Z", duration_min: 90, dog_name: "Birillo", owner_name: "Mario", ...over });

test("a feed is a valid-looking VCALENDAR with CRLF line ends", () => {
  const out = buildFeed([row()], opts);
  assert.ok(out.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(out.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(out), "every line ends with CRLF, never a bare LF");
  assert.match(out, /X-WR-TIMEZONE:Europe\/Rome/);
});

test("an event has start, end = start + duration, a stable UID and the dog (owner) as title", () => {
  const out = buildFeed([row()], opts);
  assert.match(out, /UID:a1@baubau\r\n/);
  assert.match(out, /DTSTART:20261110T090000Z\r\n/);
  assert.match(out, /DTEND:20261110T103000Z\r\n/);
  assert.match(out, /DTSTAMP:20261105T100000Z\r\n/);
  assert.match(out, /SUMMARY:Birillo \(Mario\)\r\n/);
});

test("the end crosses midnight and month correctly", () => {
  assert.match(buildFeed([row({ starts_at: "2026-11-30T23:30:00Z", duration_min: 90 })], opts), /DTEND:20261201T010000Z/);
});

test("NO private data leaks into the feed: notes, health, phone are not even accepted", () => {
  const out = buildFeed([row({ notes: "allergico al pollo", health_notes: "cuore", phone: "333 1234567" })], opts);
  for (const secret of ["allergico", "cuore", "333"]) assert.ok(!out.includes(secret), secret);
});

test("title falls back when the dog is gone, and owner is optional", () => {
  assert.equal(appointmentSummary(row({ dog_name: null })), "Birillo");
  assert.equal(appointmentSummary(row({ dog_name: "Luna", owner_name: null })), "Luna");
  assert.equal(appointmentSummary(row({ dog_name: " Luna ", owner_name: "  " })), "Luna");
});

test("special characters are escaped (this was a bug: the old function wrote a bare ';')", () => {
  assert.equal(icsEscape("a;b,c"+String.fromCharCode(92)+"d"+String.fromCharCode(10)+"e"), String.raw`a\;b\,c\\d\ne`);
  const out = buildFeed([row({ dog_name: "Rex; il \"grande\", davvero" })], opts);
  assert.match(out, /SUMMARY:Rex\\; il "grande"\\, davvero \(Mario\)/);
});

test("long lines are folded at 75 octets and never inside a multi-byte character", () => {
  const long = "SUMMARY:" + "è".repeat(60);
  const folded = icsFold(long);
  for (const line of folded.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  assert.equal(folded.replace(/\r\n /g, ""), long, "unfolding gives back the original");
  assert.equal(icsFold("short"), "short");
});

test("icsUtc pads", () => {
  assert.equal(icsUtc(new Date("2026-01-02T03:04:05Z")), "20260102T030405Z");
});

test("no appointments is still a valid, empty calendar", () => {
  const out = buildFeed([], opts);
  assert.ok(!out.includes("BEGIN:VEVENT"));
  assert.ok(out.includes("END:VCALENDAR"));
});
