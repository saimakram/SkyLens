import test from "node:test";
import assert from "node:assert/strict";
import { num, pct, mins, label } from "../src/lib/format.js";

test("num formats and handles missing", () => {
  assert.equal(num(1234567), "1,234,567");
  assert.equal(num(null), "–");
  assert.equal(num(undefined), "–");
  assert.equal(num(NaN), "–");
  assert.equal(num(3.14159, 2), "3.14");
});
test("pct and mins keep unknown as a dash, never zero", () => {
  assert.equal(pct(null), "–");
  assert.equal(pct(27.74), "27.7%");
  assert.equal(mins(undefined), "–");
  assert.equal(mins(15), "15 min");
});
test("label humanises column names", () => {
  assert.equal(label("dep_delay_min"), "Dep delay MIN");
  assert.equal(label("flight_iata"), "Flight IATA");
});

import { delayText, rowsToCsv, initials, dateShort, timeHM } from "../src/lib/format.js";
test("delayText distinguishes missing from zero", () => {
  assert.equal(delayText(null), "No data");
  assert.equal(delayText(undefined), "No data");
  assert.equal(delayText(0), "0 min");
  assert.equal(delayText(25), "+25 min");
});
test("rowsToCsv escapes commas, quotes and keeps blanks blank", () => {
  const csv = rowsToCsv([{ a: "x,y", b: null, c: 'say "hi"' }], [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }]);
  assert.equal(csv, 'A,B,C\n"x,y",,"say ""hi"""');
});
test("initials prefer a short IATA code and never invent a logo", () => {
  assert.equal(initials("Air New Zealand", "NZ"), "NZ");
  assert.equal(initials("Qatar Airways", ""), "QA");
});
test("date helpers read ISO strings without timezone drift", () => {
  assert.equal(dateShort("2026-10-09"), "Oct 9");
  assert.equal(timeHM("2026-10-09T11:55:00+00:00"), "11:55");
  assert.equal(timeHM(null), "–");
});
