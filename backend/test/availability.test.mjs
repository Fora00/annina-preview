// Run: pnpm --filter annina-backend test   (Node's own runner, no dependencies;
// imports the shared .ts through type stripping, Node >= 22.18)
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, checkSettings, computeAvailability, isoWeekday, todayIn, zonedToUtcMs,
} from "../supabase/functions/_shared/availability.ts";

// Monday 2 Nov 2026, 10:00 UTC = 11:00 in Rome (CET, UTC+1).
const MON = new Date("2026-11-02T10:00:00Z");
const base = (over = {}) => ({ settings: DEFAULT_SETTINGS, closures: [], busy: [], now: MON, from: "2026-11-02", to: "2026-11-30", ...over });
const times = (res, date) => (res[date] ?? []).map((s) => s.t);

test("only the days with opening hours are offered", () => {
  const res = computeAvailability(base());
  for (const closed of ["2026-11-08", "2026-11-09", "2026-11-15", "2026-11-16"]) {
    assert.equal(closed in res, false, `${closed} is a Sunday/Monday and must be closed`);
  }
  assert.ok("2026-11-10" in res, "a Tuesday is open");
  assert.ok("2026-11-14" in res, "a Saturday is open");
});

test("notice: nothing sooner than minNoticeHours, and the boundary instant is allowed", () => {
  const res = computeAvailability(base());
  assert.equal("2026-11-03" in res, false, "Tuesday is within 48h of Monday 11:00");
  assert.equal(times(res, "2026-11-04")[0], "11:00", "48h after Mon 11:00 is Wed 11:00 exactly");
});

test("an appointment must fit inside the window", () => {
  const res = computeAvailability(base());
  assert.deepEqual(times(res, "2026-11-10").slice(0, 6), ["09:00", "09:30", "10:00", "10:30", "11:00", "14:30"]);
  assert.equal(times(res, "2026-11-10").includes("11:30"), false, "11:30 + 90 min runs past 12:30");
  assert.equal(times(res, "2026-11-10").includes("16:30"), true, "16:30 + 90 min ends exactly at 18:00");
  assert.equal(times(res, "2026-11-10").includes("17:00"), false);
});

test("slots carry the exact UTC instant, DST included", () => {
  assert.equal(zonedToUtcMs("2026-10-24", "09:00", "Europe/Rome"), Date.parse("2026-10-24T07:00:00Z"), "CEST, UTC+2");
  assert.equal(zonedToUtcMs("2026-10-25", "12:00", "Europe/Rome"), Date.parse("2026-10-25T11:00:00Z"), "after the clocks went back");
  assert.equal(zonedToUtcMs("2026-03-29", "12:00", "Europe/Rome"), Date.parse("2026-03-29T10:00:00Z"), "after the clocks went forward");
  const res = computeAvailability(base());
  assert.equal(res["2026-11-10"][0].s, "2026-11-10T08:00:00.000Z", "09:00 in Rome in November is 08:00Z");
});

test("closures remove whole days, both ends included", () => {
  const res = computeAvailability(base({ closures: [{ starts_on: "2026-11-10", ends_on: "2026-11-12" }] }));
  for (const d of ["2026-11-10", "2026-11-11", "2026-11-12"]) assert.equal(d in res, false, d);
  assert.ok("2026-11-13" in res);
});

test("a busy appointment blocks its slots plus the buffer, not the whole day", () => {
  // Wed 11 Nov, 10:00 Rome = 09:00Z, 90 min → busy until 11:30, +15 min buffer.
  const busy = [{ starts_at: "2026-11-11T09:00:00Z", duration_min: 90 }];
  const res = computeAvailability(base({ busy }));
  assert.deepEqual(times(res, "2026-11-11"), ["14:30", "15:00", "15:30", "16:00", "16:30"], "the morning is gone, the afternoon stays");
});

test("capacity 2 allows one overlapping appointment", () => {
  const busy = [{ starts_at: "2026-11-11T09:00:00Z", duration_min: 90 }];
  const settings = { ...DEFAULT_SETTINGS, capacity: 2 };
  assert.ok(times(computeAvailability(base({ busy, settings })), "2026-11-11").includes("10:00"));
  const two = [...busy, { starts_at: "2026-11-11T09:30:00Z", duration_min: 60 }];
  assert.equal(times(computeAvailability(base({ busy: two, settings })), "2026-11-11").includes("10:00"), false, "two overlapping = full");
});

test("the range is clamped to today … today + maxDaysAhead", () => {
  const res = computeAvailability(base({ from: "2020-01-01", to: "2099-01-01" }));
  const dates = Object.keys(res).sort();
  assert.ok(dates[0] >= "2026-11-02");
  assert.ok(dates.at(-1) <= "2027-01-31", "Nov 2 + 90 days is Jan 31");
});

test("malformed windows are ignored, not trusted", () => {
  const settings = { ...DEFAULT_SETTINGS, weekly: { ...DEFAULT_SETTINGS.weekly, "2": [["9:00", "10"], ["18:00", "09:00"], "nope", ["14:00", "16:00"]] } };
  assert.deepEqual(times(computeAvailability(base({ settings })), "2026-11-10"), ["14:00", "14:30"]);
});

test("helpers", () => {
  assert.equal(isoWeekday("2026-11-02"), "1");
  assert.equal(isoWeekday("2026-11-08"), "7");
  assert.equal(todayIn(new Date("2026-11-02T23:30:00Z"), "Europe/Rome"), "2026-11-03", "23:30Z is already tomorrow in Rome");
});

test("checkSettings accepts the defaults and says what is wrong otherwise", () => {
  assert.equal(checkSettings(DEFAULT_SETTINGS).ok, true);
  const bad = (patch) => checkSettings({ ...DEFAULT_SETTINGS, ...patch });
  assert.match(bad({ bufferMin: -1 }).error, /pausa/);
  assert.match(bad({ weekly: { ...DEFAULT_SETTINGS.weekly, "2": [["9:00", "12:00"]] } }).error, /09:00/);
  assert.match(bad({ weekly: { ...DEFAULT_SETTINGS.weekly, "2": [["12:00", "09:00"]] } }).error, /fine/);
  assert.match(bad({ weekly: { ...DEFAULT_SETTINGS.weekly, "2": [["09:00", "12:00"], ["11:00", "15:00"]] } }).error, /sovrappongono/);
  assert.match(bad({ timezone: "Mars/Olympus" }).error, /Fuso/);
});

test("the buffer keeps a gap after an appointment (it must be decisive, not decoration)", () => {
  // Wed 11 Nov, 13:00–14:30 Rome (12:00Z, 90 min): no opening window covers it, but
  // with a 15-minute buffer the 14:30 start is still too close; 15:00 is fine.
  const busy = [{ starts_at: "2026-11-11T12:00:00Z", duration_min: 90 }];
  assert.equal(times(computeAvailability(base({ busy })), "2026-11-11").includes("14:30"), false, "14:30 is inside the buffer");
  const noBuffer = { ...DEFAULT_SETTINGS, bufferMin: 0 };
  assert.equal(times(computeAvailability(base({ busy, settings: noBuffer })), "2026-11-11").includes("14:30"), true, "without a buffer it is free");
});

test("wall-clock times next to a DST change resolve to the right instant", () => {
  // Clocks go back at 03:00 → 02:00 CEST on 25 Oct: 01:00 that night is still CEST (UTC+2).
  assert.equal(zonedToUtcMs("2026-10-25", "01:00", "Europe/Rome"), Date.parse("2026-10-24T23:00:00Z"));
  // Clocks go forward at 02:00 → 03:00 on 29 Mar: 01:30 that night is still CET (UTC+1).
  assert.equal(zonedToUtcMs("2026-03-29", "01:30", "Europe/Rome"), Date.parse("2026-03-29T00:30:00Z"));
});

test("the SQL seed and DEFAULT_SETTINGS say the same thing", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n");
  const seed = sql.match(/insert into availability_settings \(id, data\) values \(true,\s*'(\{.*?\})'::jsonb/s)?.[1];
  assert.ok(seed, "seed JSON not found in the migrations");
  assert.deepEqual(JSON.parse(seed), DEFAULT_SETTINGS);
});

test("the request form accepts an ISO slot, an empty one, and nothing else", async () => {
  const { requestCheck } = await import("../supabase/functions/_shared/specs.ts");
  const email = "a@example.com";
  assert.equal(requestCheck({ email, slot: "" }), true);
  assert.equal(requestCheck({ email, slot: "2026-11-21T09:30:00.000Z" }), true);
  assert.equal(requestCheck({ email, slot: "2026-11-21T09:30:00Z" }), true);
  for (const bad of ["domani", "2026-11-21", "2026-11-21T09:30:00+01:00", "<script>", "2026-11-21T09:30:00.000Z; drop"]) {
    assert.equal(requestCheck({ email, slot: bad }), false, bad);
  }
});

/* -- a pending request holds its slot ---------------------------------------------- */
import { MAX_HOLDS, pendingHolds, slotIsOffered, dateOfInstant } from "../supabase/functions/_shared/availability.ts";

const REQ_AT = "2026-11-02T08:00:00Z"; // Mon 09:00 Rome, an hour before MON
const open = (slot, created_at = REQ_AT) => ({ slot, created_at });

test("holds: an open request blocks its slot for everyone else", () => {
  // Someone asked for Tue 10 Nov 10:00 Rome (09:00Z).
  const holds = pendingHolds([open("2026-11-10T09:00:00.000Z")], DEFAULT_SETTINGS, MON);
  assert.equal(holds.length, 1);
  const without = times(computeAvailability(base()), "2026-11-10");
  const withHold = times(computeAvailability(base({ busy: holds })), "2026-11-10");
  assert.ok(without.includes("10:00") && !withHold.includes("10:00"), "10:00 is no longer offered");
  // The hold lasts a whole appointment (90 min) plus the buffer: every overlapping start goes, not only 10:00.
  assert.deepEqual(withHold.filter((t) => t < "13:00"), [], "the whole morning overlaps the held 90 minutes");
  assert.ok(withHold.includes("14:30"), "the rest of the day is untouched");
});

test("holds: a flood cannot empty the calendar, and the earliest requests keep their time", () => {
  const at = (i) => new Date(Date.parse("2026-11-10T09:00:00Z") + i * 86_400_000).toISOString();
  // Newest first, as a database might return them: the age decides, not the order given.
  const flood = Array.from({ length: 50 }, (_, i) => open(at(i), new Date(MON.getTime() - i * 60_000).toISOString()));
  const holds = pendingHolds(flood, DEFAULT_SETTINGS, MON);
  assert.equal(holds.length, MAX_HOLDS);
  assert.deepEqual(holds.map((h) => h.starts_at), Array.from({ length: MAX_HOLDS }, (_, i) => at(49 - i)));
});

test("holds: they lapse after holdHours, can be turned off, and ignore junk", () => {
  const slot = "2026-11-10T09:00:00.000Z";
  assert.equal(pendingHolds([open(slot)], DEFAULT_SETTINGS, new Date("2026-11-04T07:00:00Z")).length, 1, "47h after the request");
  assert.equal(pendingHolds([open(slot)], DEFAULT_SETTINGS, new Date("2026-11-04T09:00:00Z")).length, 0, "49h after the request");
  assert.equal(pendingHolds([open(slot)], { ...DEFAULT_SETTINGS, holdHours: 0 }, MON).length, 0, "0 turns it off");
  // The edge case that used to hide a redundant branch: a request made at this very instant.
  assert.equal(pendingHolds([open(slot, MON.toISOString())], { ...DEFAULT_SETTINGS, holdHours: 0 }, MON).length, 0, "0 hours, request made now");
  assert.equal(pendingHolds([open("")], DEFAULT_SETTINGS, MON).length, 0, "free-text request holds nothing");
  assert.equal(pendingHolds([open("not a date")], DEFAULT_SETTINGS, MON).length, 0);
  assert.equal(pendingHolds([open("2026-11-01T09:00:00Z")], DEFAULT_SETTINGS, MON).length, 0, "a slot already in the past");
});

test("slotIsOffered / dateOfInstant", () => {
  const days = computeAvailability(base());
  assert.equal(slotIsOffered(days, "2026-11-10T08:00:00.000Z"), true, "09:00 Rome");
  assert.equal(slotIsOffered(days, "2026-11-10T08:00:00Z"), true, "same instant, no millis");
  assert.equal(slotIsOffered(days, "2026-11-10T08:15:00.000Z"), false, "not on the step");
  assert.equal(slotIsOffered(days, "2026-11-08T09:00:00.000Z"), false, "a Sunday");
  assert.equal(slotIsOffered(days, "garbage"), false);
  assert.equal(dateOfInstant("2026-11-10T23:30:00Z", "Europe/Rome"), "2026-11-11", "23:30Z is already tomorrow in Rome");
});

test("settings saved before holdHours existed are still accepted", () => {
  const { holdHours: _gone, ...old } = DEFAULT_SETTINGS;
  const r = checkSettings(old);
  assert.equal(r.ok, true);
  assert.equal(r.value.holdHours, DEFAULT_SETTINGS.holdHours);
  assert.match(checkSettings({ ...DEFAULT_SETTINGS, holdHours: 9999 }).error, /blocco/);
});

/* -- breeds and the time Annina sets for each ---------------------------------------- */
import { durationFor, slugify } from "../supabase/functions/_shared/availability.ts";
import { COMMON_BREEDS } from "../supabase/functions/_shared/breeds.ts";

test("durationFor: the time Annina set for the breed; anything else takes the default", () => {
  const s = DEFAULT_SETTINGS;
  assert.equal(durationFor(s, "labrador-retriever"), 90, "labrador 1h30");
  assert.equal(durationFor(s, "shiba-inu"), 120, "shiba 2h");
  assert.equal(durationFor(s, "chihuahua"), 30, "chihuahua 30m");
  assert.equal(durationFor(s, "non-esiste"), s.defaultDurationMin, "a breed not in the list");
  assert.equal(durationFor(s, ""), s.defaultDurationMin, "\"other breed\" is an empty id");
  assert.equal(durationFor(s, null), s.defaultDurationMin);
  assert.equal(durationFor(s, undefined), s.defaultDurationMin);
  assert.equal(durationFor({ ...s, breeds: [] }, "chihuahua"), s.defaultDurationMin, "an empty list: everything takes the default");
  assert.equal(durationFor({ ...s, breeds: [{ id: "x", name: "X", minutes: 45 }], defaultDurationMin: 77 }, "x"), 45, "her list, not the built-in one");
});

test("slugify: a stable id from a name", () => {
  assert.equal(slugify("Shiba Inu"), "shiba-inu");
  assert.equal(slugify("Cirneco dell'Etna"), "cirneco-dell-etna");
  assert.equal(slugify("  Bichon Frisé!  "), "bichon-frise");
  assert.equal(slugify("???"), "");
  assert.ok(slugify("x".repeat(200)).length <= 40);
});

test("breeds: validated, and settings saved before they existed still load", () => {
  const bad = (breeds) => checkSettings({ ...DEFAULT_SETTINGS, breeds });
  const ok = { id: "shiba-inu", name: "Shiba Inu", minutes: 120 };
  assert.equal(bad([ok]).ok, true);
  assert.equal(bad([]).ok, true, "no breeds is allowed: everything takes the default");
  assert.match(bad([{ ...ok, name: "  " }]).error, /nome/);
  assert.match(bad([{ ...ok, name: "x".repeat(61) }]).error, /nome/);
  assert.match(bad([{ ...ok, id: "Shiba Inu" }]).error, /identificativo/);
  assert.match(bad([{ ...ok, id: "" }]).error, /identificativo/);
  assert.match(bad([ok, { ...ok, name: "Altro Shiba" }]).error, /stesso identificativo/);
  assert.match(bad([{ ...ok, minutes: 14 }]).error, /tempo/, "shorter than an appointment may be");
  assert.match(bad([{ ...ok, minutes: 601 }]).error, /tempo/);
  assert.match(bad([{ ...ok, minutes: 90.5 }]).error, /tempo/);
  assert.match(bad([{ ...ok, minutes: "90" }]).error, /tempo/);
  assert.match(bad(Array.from({ length: 101 }, (_, i) => ({ ...ok, id: `b${i}` }))).error, /Al massimo 100/);
  assert.equal(bad(Array.from({ length: 100 }, (_, i) => ({ ...ok, id: `b${i}` }))).ok, true, "exactly the maximum is fine");
  const { breeds: _gone, ...old } = DEFAULT_SETTINGS;
  const r = checkSettings(old);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.breeds, DEFAULT_SETTINGS.breeds);
  assert.equal(checkSettings({ ...DEFAULT_SETTINGS, breeds: [{ id: "x", name: "  Spazi  ", minutes: 60, extra: "dropped" }] }).value.breeds[0].name, "Spazi", "names are trimmed, unknown keys dropped");
});

test("holds last as long as Annina's time for the breed the request picked", () => {
  const slot = "2026-11-10T09:00:00.000Z"; // Tue 10:00 Rome
  const open = (extra = {}) => ({ slot, created_at: REQ_AT, ...extra });
  const holdLength = (req) => pendingHolds([req], DEFAULT_SETTINGS, MON)[0].duration_min;
  assert.equal(holdLength(open()), 90, "no breed: the default");
  assert.equal(holdLength(open({ breed_id: "chihuahua" })), 30);
  assert.equal(holdLength(open({ breed_id: "shiba-inu" })), 120);
  assert.equal(holdLength(open({ breed_id: "non-esiste" })), 90, "a breed removed from the list since");
  // a short hold leaves more of the day free than a long one
  const free = (breed) => times(computeAvailability(base({ busy: pendingHolds([open({ breed_id: breed })], DEFAULT_SETTINGS, MON), durationMin: 15 })), "2026-11-10");
  assert.ok(free("chihuahua").length > free("shiba-inu").length, `${free("chihuahua").length} vs ${free("shiba-inu").length}`);
});

test("start times touch an existing appointment, so a gap that fits is not wasted", () => {
  // Saturday 7 Nov: one window, 09:00–13:00. An appointment 10:30–12:00 Rome (09:30Z), 15 min pause.
  const sat = { starts_at: "2026-11-07T09:30:00.000Z", duration_min: 90 };
  const early = new Date("2026-11-02T08:00:00Z"); // notice is not the point here
  const at = (mins) => times(computeAvailability(base({ busy: [sat], now: early, durationMin: mins })), "2026-11-07");
  assert.deepEqual(at(90), [], "90 min fits neither before (would start 08:45) nor after (ends 13:45)");
  assert.deepEqual(at(60), ["09:00", "09:15"], "09:15 is off the 30-minute grid but ends exactly one pause before 10:30");
  assert.deepEqual(at(45), ["09:00", "09:30", "12:15"], "right after: 12:15 + 45 min ends exactly at 13:00");
  assert.ok(!at(60).includes("09:30"), "09:30 would run into the pause");
});

test("the Saturday of the booking at 10:30: each breed finds its own room", () => {
  const sat = { starts_at: "2026-11-07T09:30:00.000Z", duration_min: 90 };
  const early = new Date("2026-11-02T08:00:00Z");
  const free = (id) => times(computeAvailability(base({ busy: [sat], now: early, durationMin: durationFor(DEFAULT_SETTINGS, id) })), "2026-11-07");
  assert.deepEqual(free("chihuahua"), ["09:00", "09:30", "09:45", "12:15", "12:30"], "30 minutes fit before and after");
  assert.deepEqual(free("labrador-retriever"), [], "an hour and a half fits nowhere around it");
});

test("touching times: never overlap, never leave the window, never duplicate, always sorted", () => {
  const busy = [
    { starts_at: "2026-11-10T09:00:00Z", duration_min: 90 },  // Tue 10:00 Rome
    { starts_at: "2026-11-10T14:00:00Z", duration_min: 60 },  // Tue 15:00 Rome
  ];
  const early = new Date("2026-11-02T08:00:00Z");
  for (const mins of [15, 30, 45, 60, 90, 120]) {
    const slots = computeAvailability(base({ busy, now: early, durationMin: mins }))["2026-11-10"] ?? [];
    const instants = slots.map((s) => Date.parse(s.s));
    assert.deepEqual(instants, [...new Set(instants)].sort((a, b) => a - b), `${mins}: sorted and unique`);
    for (const s of slots) {
      const start = Date.parse(s.s), end = start + mins * 60_000;
      for (const b of busy) {
        const bs = Date.parse(b.starts_at), be = bs + b.duration_min * 60_000;
        assert.ok(end + 15 * 60_000 <= bs || start >= be + 15 * 60_000, `${mins} min at ${s.t} breaks the 15-min pause around a booking`);
      }
      const inWindow = (a, z) => start >= Date.parse(`2026-11-10T${a}:00+01:00`) && end <= Date.parse(`2026-11-10T${z}:00+01:00`);
      assert.ok(inWindow("09:00", "12:30") || inWindow("14:30", "18:00"), `${mins} min at ${s.t} is outside every opening window`);
    }
  }
});

test("suggested breeds: names only, sorted, no duplicates, nothing about size or time", () => {
  assert.ok(COMMON_BREEDS.length >= 60);
  assert.deepEqual([...COMMON_BREEDS], [...new Set(COMMON_BREEDS)], "no duplicates");
  assert.deepEqual([...COMMON_BREEDS], [...COMMON_BREEDS].sort((a, b) => a.localeCompare(b, "it", { sensitivity: "base" })), "sorted for a datalist");
  assert.ok(COMMON_BREEDS.includes("Labrador Retriever") && COMMON_BREEDS.includes("Shiba Inu") && COMMON_BREEDS.includes("Chihuahua"));
  for (const name of COMMON_BREEDS) assert.ok(name.trim() === name && name.length > 1 && name.length <= 60, name);
});
