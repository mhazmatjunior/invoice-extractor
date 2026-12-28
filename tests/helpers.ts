import type { Sample } from "../lib/samples";
import { FIELD_NAMES, type Extraction } from "../lib/schema";
import { dateReadings, numbersIn } from "../lib/readings";

/** Builds the answer a perfect model would give, with quotes taken from the real document text. */
export function perfectAnswer(sample: Sample, text: string): Extraction {
  const words = text.split(/\s{2,}|\n/).flatMap((part) => [part.trim(), ...part.trim().split(" ")]);
  const quote = (value: string | number | null, field: string): string | null => {
    if (value === null) return null;
    if (field === "currency") return text.match(/[£$€]/)?.[0] ?? null;
    if (typeof value === "number") return words.find((w) => /[£$€]/.test(w) && numbersIn(w).has(value)) ?? String(value);
    if (field.endsWith("Date")) {
      const dates = text.match(/\d{1,2} [A-Z][a-z]+ \d{4}|\d\d[./]\d\d[./]\d{4}/g) ?? [];
      const hits = dates.filter((d) => dateReadings(d).includes(value));
      return hits[field === "dueDate" ? hits.length - 1 : 0] ?? value;
    }
    return value;
  };
  const fields = Object.fromEntries(
    FIELD_NAMES.map((f) => [f, { value: sample.fields[f], source: quote(sample.fields[f], f) }]),
  );
  return { isInvoice: true, ...fields, lineItems: structuredClone(sample.lineItems) } as Extraction;
}
