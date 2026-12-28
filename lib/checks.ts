import { dateReadings, findQuote, numberReadings, numbersIn } from "./readings";
import { FIELD_NAMES, LABELS, MONEY_FIELDS, type Extraction, type FieldName, type MoneyField } from "./schema";

/**
 * confirmed: found in the document, or proven by the arithmetic
 * unconfirmed: read from a picture, so there is no text to compare it with
 * check: something does not add up, and a person should look
 * empty: an optional field the document does not have
 */
export type Status = "confirmed" | "unconfirmed" | "check" | "empty";
export type Result = { status: Status; reasons: string[] };
export type CheckResults = { fields: Record<FieldName, Result>; lines: Result[] };

const REQUIRED: readonly FieldName[] = ["supplierName", "invoiceNumber", "issueDate", "currency", "total"];

const cents = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => cents(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const close = (a: number, b: number, tolerance = 0.011) => Math.abs(a - b) <= tolerance;

function longDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

function dateProblems(value: string, source: string | null): string[] {
  if (!isRealDate(value)) return [`“${value}” is not a valid date. Use YYYY-MM-DD.`];
  if (!source) return [];
  const readings = dateReadings(source);
  if (readings.length > 0 && !readings.includes(value)) {
    return [`The document says “${source}”, which doesn’t match ${longDate(value)}.`];
  }
  if (readings.length > 1) {
    return [`“${source}” could mean ${readings.map(longDate).join(" or ")}.`];
  }
  return [];
}

const SHARED_SYMBOLS: Record<string, string> = {
  $: "US, Canadian, Australian or other dollars",
  "¥": "Japanese yen or Chinese yuan",
};

function currencyProblems(value: string, source: string | null): string[] {
  if (!/^[A-Z]{3}$/.test(value)) return [`“${value}” is not a three-letter currency code.`];
  const symbol = source?.replace(/[\d\s.,]/g, "") ?? "";
  return SHARED_SYMBOLS[symbol] ? [`The document only shows “${symbol}”, which could be ${SHARED_SYMBOLS[symbol]}.`] : [];
}

/** Is this amount what the quoted text says? */
function quoteHasAmount(source: string, value: number): boolean {
  return numbersIn(source).has(Math.abs(value)) || numberReadings(source).includes(Math.abs(value));
}

/**
 * The LLM only reads. These rules decide what to trust, so a confident wrong answer still gets flagged.
 * Fields in `accepted` were confirmed or corrected by a person, so they are not flagged again.
 */
export function runChecks(
  e: Extraction,
  text: string | null,
  accepted: ReadonlySet<string> = new Set(),
): CheckResults {
  const reasons = Object.fromEntries(FIELD_NAMES.map((f) => [f, [] as string[]])) as Record<FieldName, string[]>;
  const proven = new Set<FieldName>();

  // 1. Is each value really in the document?
  for (const f of FIELD_NAMES) {
    const { value, source } = e[f];
    if (value === null || value === "") {
      if (REQUIRED.includes(f)) reasons[f].push(`${LABELS[f]} was not found in the document.`);
      continue;
    }
    if (text !== null) {
      if (!source || !findQuote(text, source)) {
        reasons[f].push("This value could not be matched to the text of the document.");
      } else if (typeof value === "number" && !quoteHasAmount(source, value)) {
        reasons[f].push(`The document says “${source}”, which doesn’t match ${money(value)}.`);
      }
    }
  }

  // Names and numbers copied as they are must match their own quote too.
  for (const f of ["supplierName", "customerName", "invoiceNumber", "purchaseOrder"] as const) {
    const { value, source } = e[f];
    if (value && source && text !== null && reasons[f].length === 0 && !findQuote(source, value)) {
      reasons[f].push(`The document says “${source}”.`);
    }
  }

  // 2. Dates and currency
  for (const f of ["issueDate", "dueDate"] as const) {
    if (e[f].value) reasons[f].push(...dateProblems(e[f].value, e[f].source));
  }
  if (e.currency.value) reasons.currency.push(...currencyProblems(e.currency.value, e.currency.source));
  const { value: issued } = e.issueDate;
  const { value: due } = e.dueDate;
  if (issued && due && isRealDate(issued) && isRealDate(due) && due < issued) {
    reasons.dueDate.push("The due date is before the invoice date.");
  }

  // 3. Arithmetic
  const written = text === null ? null : numbersIn(text);
  const lines: Result[] = e.lineItems.map((line, i) => {
    const problems: string[] = [];
    const { quantity, unitPrice, amount } = line;
    if (amount === null) problems.push("The amount is missing.");
    if (quantity !== null && unitPrice !== null && amount !== null && !close(quantity * unitPrice, amount, 0.021)) {
      problems.push(`${quantity} × ${money(unitPrice)} is ${money(quantity * unitPrice)}, not ${money(amount)}.`);
    }
    if (written) {
      for (const n of [quantity, unitPrice, amount]) {
        if (n !== null && !written.has(Math.abs(n))) problems.push(`${n} does not appear in the document.`);
      }
    }
    if (accepted.has(`line-${i}`)) return { status: "confirmed", reasons: [] };
    if (problems.length) return { status: "check", reasons: problems };
    const multiplied = quantity !== null && unitPrice !== null && amount !== null;
    return { status: text === null && !multiplied ? "unconfirmed" : "confirmed", reasons: [] };
  });

  const amounts = e.lineItems.map((l) => l.amount);
  const linesTotal =
    amounts.length > 0 && amounts.every((a) => a !== null) ? cents(amounts.reduce<number>((s, a) => s + a!, 0)) : null;
  const rounding = 0.011 + amounts.length * 0.005;

  const subtotal = e.subtotal.value;
  if (subtotal !== null && linesTotal !== null) {
    if (close(linesTotal, subtotal, rounding)) proven.add("subtotal");
    else reasons.subtotal.push(`The lines add up to ${money(linesTotal)}, not ${money(subtotal)}.`);
  }

  const total = e.total.value;
  const base = subtotal ?? linesTotal;
  if (total !== null && base !== null) {
    const beforeTax = base - Math.abs(e.discount.value ?? 0) + (e.shipping.value ?? 0);
    const expected = cents(beforeTax + (e.tax.value ?? 0));
    if (close(expected, total, rounding)) {
      for (const f of MONEY_FIELDS) if (e[f].value !== null) proven.add(f);
    } else if (!close(beforeTax, total, rounding)) {
      // The second case is an invoice whose prices already include tax.
      reasons.total.push(`The amounts add up to ${money(expected)}, not ${money(total)}.`);
    }
  }
  if (e.lineItems.length === 0) reasons.total.push("No line items were found, so the total could not be checked.");

  const fields = Object.fromEntries(
    FIELD_NAMES.map((f): [FieldName, Result] => {
      if (accepted.has(f)) return [f, { status: "confirmed", reasons: [] }];
      if (reasons[f].length) return [f, { status: "check", reasons: reasons[f] }];
      if (e[f].value === null || e[f].value === "") return [f, { status: "empty", reasons: [] }];
      return [f, { status: text === null && !proven.has(f as MoneyField) ? "unconfirmed" : "confirmed", reasons: [] }];
    }),
  ) as Record<FieldName, Result>;

  return { fields, lines };
}

export function countFlags(r: CheckResults): number {
  return [...Object.values(r.fields), ...r.lines].filter((x) => x.status === "check").length;
}
