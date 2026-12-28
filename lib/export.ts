import type { CheckResults } from "./checks";
import { FIELD_NAMES, LABELS, MONEY_FIELDS, type Extraction, type MoneyField } from "./schema";

export type ExportItem = { name: string; extraction: Extraction; checks: CheckResults };
export type Cell = string | number | null;

const isMoney = (f: string): f is MoneyField => (MONEY_FIELDS as readonly string[]).includes(f);

export const INVOICE_HEADER = ["File", ...FIELD_NAMES.map((f) => LABELS[f]), "Needs checking"];
export const LINE_HEADER = ["File", "Invoice number", "Description", "Quantity", "Unit price", "Amount", "Needs checking"];

export function invoiceRows(items: ExportItem[]): Cell[][] {
  return items.map(({ name, extraction, checks }) => {
    const flagged = FIELD_NAMES.filter((f) => checks.fields[f].status === "check").map((f) => LABELS[f]);
    const badLines = checks.lines.filter((l) => l.status === "check").length;
    if (badLines) flagged.push(`${badLines} line item${badLines === 1 ? "" : "s"}`);
    return [name, ...FIELD_NAMES.map((f) => extraction[f].value), flagged.join(", ") || null];
  });
}

export function lineRows(items: ExportItem[]): Cell[][] {
  return items.flatMap(({ name, extraction, checks }) =>
    extraction.lineItems.map((line, i): Cell[] => [
      name, extraction.invoiceNumber.value, line.description, line.quantity, line.unitPrice, line.amount,
      checks.lines[i].reasons.join(" ") || null,
    ]),
  );
}

/** Text that starts like a formula gets a quote mark in front, so a spreadsheet can't run it. */
export function csvCell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(items: ExportItem[]): string {
  // The mark at the start makes Excel read letters such as ö correctly.
  return "\ufeff" + [INVOICE_HEADER, ...invoiceRows(items)].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

export function toSheets(items: ExportItem[]) {
  const head = (cells: string[]) => cells.map((value) => ({ value, type: String, fontWeight: "bold" as const }));
  const body = (rows: Cell[][], moneyColumns: Set<number>) =>
    rows.map((row) =>
      row.map((value, i) => {
        if (value === null) return null;
        if (typeof value === "number") {
          return { value, type: Number, ...(moneyColumns.has(i) ? { format: "#,##0.00" } : {}) };
        }
        return { value, type: String };
      }),
    );
  const invoiceMoney = new Set(FIELD_NAMES.flatMap((f, i) => (isMoney(f) ? [i + 1] : [])));
  const widths = (list: number[]) => list.map((width) => ({ width }));
  return [
    {
      sheet: "Invoices",
      data: [head(INVOICE_HEADER), ...body(invoiceRows(items), invoiceMoney)],
      columns: widths([24, 26, 26, 16, 16, 13, 13, 10, 12, 12, 12, 12, 12, 36]),
      stickyRowsCount: 1,
    },
    {
      sheet: "Line items",
      data: [head(LINE_HEADER), ...body(lineRows(items), new Set([4, 5]))],
      columns: widths([24, 16, 38, 10, 12, 12, 44]),
      stickyRowsCount: 1,
    },
  ];
}
