import assert from "node:assert/strict";
import { test } from "node:test";
import { dateReadings, findQuote, numberReadings, numbersIn } from "../lib/readings";

test("reads US, European and Swiss number styles", () => {
  assert.deepEqual(numberReadings("1,234.56"), [1234.56]);
  assert.deepEqual(numberReadings("1.234,56"), [1234.56]);
  assert.deepEqual(numberReadings("1'234.50"), [1234.5]);
  assert.deepEqual(numberReadings("89,90"), [89.9]);
  assert.deepEqual(numberReadings("1.234.567"), [1234567]);
  assert.deepEqual(numberReadings("1.234"), [1234, 1.234]);
  assert.ok(numbersIn("Total 1 234,50 €").has(1234.5));
});

test("finds both meanings of an unclear date", () => {
  assert.deepEqual(dateReadings("03/04/2026").sort(), ["2026-03-04", "2026-04-03"]);
  assert.deepEqual(dateReadings("25/12/2026"), ["2026-12-25"]);
  assert.deepEqual(dateReadings("05/05/2026"), ["2026-05-05"]);
  assert.deepEqual(dateReadings("14.11.2026"), ["2026-11-14"]);
  assert.deepEqual(dateReadings("04.03.2026"), ["2026-03-04"]);
  assert.deepEqual(dateReadings("2026-03-04"), ["2026-03-04"]);
  assert.deepEqual(dateReadings("16 November 2026"), ["2026-11-16"]);
  assert.deepEqual(dateReadings("Nov 16th, 2026"), ["2026-11-16"]);
  assert.deepEqual(dateReadings("31/02/2026"), []);
});

test("finds a quote across line breaks, and gives its place in the original", () => {
  const text = "To: Fennwick\n Garden  Centre, Bath";
  const [start, end] = findQuote(text, "fennwick garden centre")!;
  assert.equal(text.slice(start, end), "Fennwick\n Garden  Centre");
  assert.equal(findQuote(text, "Fennwick Farm"), null);
});
