import { test } from "node:test";
import assert from "node:assert/strict";
import { icsCalendar, monthGrid, resolveTiming } from "../src/calendar/index.ts";

const timezone = "Europe/Rome";

test("a date that does not exist fails instead of rolling over", () => {
  for (const start of ["2026-11-31", "2026-02-30T18:00", "2026-11-07T25:00", "2026-13-01"]) {
    assert.throws(() => resolveTiming({ start, timezone }), /Invalid event date/, start);
  }
  assert.throws(() => resolveTiming({ start: "2026-11-30", end: "2026-11-31", timezone }), /Invalid event date/);
  assert.equal(resolveTiming({ start: "2028-02-29", timezone }).startIso, "2028-02-29");
});

test("the offset follows daylight saving, and the .ics is UTC", () => {
  assert.equal(resolveTiming({ start: "2026-07-01T18:00", timezone }).startIso, "2026-07-01T18:00:00+02:00");
  assert.equal(resolveTiming({ start: "2026-11-07T18:00", timezone }).startIso, "2026-11-07T18:00:00+01:00");
  const ics = icsCalendar(
    [
      { uid: "a", title: "A", timing: { start: "2026-10-25T18:00", timezone } },
      { uid: "b", title: "B", timing: { start: "2026-12-30", end: "2026-12-31", timezone } },
    ],
    { productName: "x", host: "h.example" },
  );
  assert.match(ics, /DTSTART:20261025T170000Z\r\n/);
  // DTEND of a whole day is exclusive.
  assert.match(ics, /DTSTART;VALUE=DATE:20261230\r\nDTEND;VALUE=DATE:20270101\r\n/);
});

test("weeks start on Monday", () => {
  assert.equal(monthGrid("2026-11")[0][0].date, "2026-10-26");
});
