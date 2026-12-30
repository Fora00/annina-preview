import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, hoursFor, monday, monthDays, place } from "../src/lib/calendar.ts";
const at = (h, m, duration_min) => ({ starts_at: new Date(2027, 0, 12, h, m).toISOString(), duration_min });

test("weeks start on Monday, months are whole weeks, also across the clock change", () => {
  assert.equal(monday(new Date(2027, 0, 3)).getDate(), 28);
  for (let m = 0; m < 24; m++) { const d = monthDays(new Date(2027, m, 15)); assert.ok(d.length % 7 === 0 && d[0].getDay() === 1 && d.every((x) => x.getHours() === 0)); assert.ok(d.some((x) => x.getDate() === 1) && d.length <= 42); }
  assert.equal(addDays(new Date(2027, 2, 27), 2).getDate(), 29);
});
test("overlapping appointments stand side by side, the others take the whole width", () => {
  const p = place([at(9, 0, 120), at(10, 0, 60), at(11, 0, 60), at(15, 0, 30), at(10, 30, 15)]);
  assert.deepEqual(p.map((x) => [x.start / 60, x.lane, x.lanes]), [[9, 0, 3], [10, 1, 3], [10.5, 2, 3], [11, 0, 1], [15, 0, 1]]);
});
test("the day stretches for an early or a late one", () => {
  assert.deepEqual(hoursFor([]), [8, 19]);
  assert.deepEqual(hoursFor(place([at(7, 30, 60), at(19, 0, 90)])), [7, 21]);
});
