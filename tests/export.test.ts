import assert from "node:assert/strict";
import { test } from "node:test";
import writeExcelFile from "write-excel-file/node";
import { runChecks } from "../lib/checks";
import { csvCell, INVOICE_HEADER, invoiceRows, lineRows, toCsv, toSheets } from "../lib/export";
import { SAMPLES } from "../lib/samples";
import { perfectAnswer } from "./helpers";

const items = SAMPLES.map((s) => {
  const extraction = perfectAnswer(s, "");
  return { name: s.file, extraction, checks: runChecks(extraction, null) };
});

test("a formula in an invoice can't run in a spreadsheet", () => {
  assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell(-5), "-5");
});

test("exports one row per invoice and one per line", () => {
  assert.equal(invoiceRows(items).length, 6);
  assert.ok(invoiceRows(items).every((r) => r.length === INVOICE_HEADER.length));
  assert.equal(lineRows(items).length, 15);
  assert.match(toCsv(items), /Lindwerk Möbelbau GmbH/);
  assert.match(String(invoiceRows(items)[1].at(-1)), /Total/);
});

test("writes a real Excel file", async () => {
  const buffer = await writeExcelFile(toSheets(items)).toBuffer();
  assert.equal(buffer.subarray(0, 2).toString(), "PK");
});
