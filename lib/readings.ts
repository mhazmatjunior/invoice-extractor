/** Every number a piece of text could mean. "1.234" is 1234 in Germany and 1.234 in the US. */
export function numberReadings(token: string): number[] {
  const t = token.replace(/[\s\u00a0\u202f'’]/g, "");
  if (!/^\d[\d.,]*$/.test(t)) return [];
  const dots = t.split(".").length - 1;
  const commas = t.split(",").length - 1;

  if (dots && commas) {
    const decimal = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    return [Number(t.replaceAll(thousands, "").replace(decimal, "."))].filter(Number.isFinite);
  }
  const separator = dots ? "." : commas ? "," : null;
  if (!separator) return [Number(t)];
  const parts = t.split(separator);
  const grouped = parts.slice(1).every((p) => p.length === 3);
  if (parts.length > 2) return grouped ? [Number(parts.join(""))] : [];
  const asDecimal = Number(parts.join("."));
  return grouped ? [Number(parts.join("")), asDecimal] : [asDecimal];
}

/** All numbers written in a text, in every way they could be read. */
export function numbersIn(text: string): Set<number> {
  const found = new Set<number>();
  // First with spaces as thousands separators ("1 234,50"), then without.
  for (const pattern of [/\d{1,3}(?:[ \u00a0\u202f'’]\d{3})+(?:[.,]\d+)?/g, /\d[\d.,]*/g]) {
    for (const match of text.match(pattern) ?? []) {
      for (const n of numberReadings(match.replace(/[.,]+$/, ""))) found.add(n);
    }
  }
  return found;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(year: number, month: number, day: number): string | null {
  const y = year < 100 ? 2000 + year : year;
  const d = new Date(Date.UTC(y, month - 1, day));
  const valid = d.getUTCFullYear() === y && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return valid ? d.toISOString().slice(0, 10) : null;
}

/** Every date a piece of text could mean, as YYYY-MM-DD. "03/04/2026" gives two. */
export function dateReadings(text: string): string[] {
  const found: (string | null)[] = [];
  const t = text.toLowerCase();

  const yearFirst = t.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (yearFirst) {
    found.push(iso(+yearFirst[1], +yearFirst[2], +yearFirst[3]));
  } else {
    const numeric = t.match(/\b(\d{1,2})\s?([-/.])\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})\b/);
    if (numeric) {
      const [, a, separator, b, y] = numeric;
      found.push(iso(+y, +b, +a));
      // Dates with dots are written day first, so only slashes and dashes can be month first.
      if (separator !== ".") found.push(iso(+y, +a, +b));
    }
  }
  const dayFirst = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s.-]+([a-z]{3})[a-z]*\.?[\s,-]+(\d{4}|\d{2})\b/);
  if (dayFirst) found.push(iso(+dayFirst[3], MONTHS.indexOf(dayFirst[2]) + 1, +dayFirst[1]));
  const monthFirst = t.match(/\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (monthFirst) found.push(iso(+monthFirst[3], MONTHS.indexOf(monthFirst[1]) + 1, +monthFirst[2]));

  return [...new Set(found.filter((d): d is string => d !== null))];
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");

/** Finds a quote in a text, ignoring spaces, line breaks and capitals. Returns its start and end. */
export function findQuote(text: string, quote: string): [number, number] | null {
  const needle = squash(quote);
  if (!needle) return null;
  let packed = "";
  const positions: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i].toLowerCase();
    if (/\s/.test(c)) continue;
    for (const part of c) {
      packed += part;
      positions.push(i);
    }
  }
  const at = packed.indexOf(needle);
  return at < 0 ? null : [positions[at], positions[at + needle.length - 1] + 1];
}
