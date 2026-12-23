import test from "node:test";
import assert from "node:assert/strict";
import { holidaysOf, holidaysToAdd } from "../supabase/functions/_shared/holidays.ts";

test("Easter and Pasquetta fall on the published dates", () => {
  for (const [year, sunday, monday] of [[2024, "2024-03-31", "2024-04-01"], [2025, "2025-04-20", "2025-04-21"],
    [2026, "2026-04-05", "2026-04-06"], [2027, "2027-03-28", "2027-03-29"], [2038, "2038-04-25", "2038-04-26"]]) {
    const of = (name) => holidaysOf(year).find((h) => h.name === name).date;
    assert.equal(of("Pasqua"), sunday);
    assert.equal(of("Pasquetta"), monday);
  }
});

test("from 23 December: twelve months, each holiday once, in order", () => {
  const list = holidaysToAdd("2026-12-23", []);
  assert.equal(list.length, 13);
  assert.deepEqual(list.slice(0, 3).map((h) => h.date), ["2026-12-25", "2026-12-26", "2027-01-01"]);
  assert.equal(list.at(-1).date, "2027-12-08");
  assert.equal(new Set(list.map((h) => h.date)).size, 13);
});

test("days already closed are skipped, both ends included; a second tap adds nothing", () => {
  const xmas = holidaysToAdd("2026-12-23", [{ starts_on: "2026-12-25", ends_on: "2027-01-06" }]);
  assert.equal(xmas[0].date, "2027-03-28");
  const all = holidaysToAdd("2026-12-23", []).map((h) => ({ starts_on: h.date, ends_on: h.date }));
  assert.deepEqual(holidaysToAdd("2026-12-23", all), []);
});
