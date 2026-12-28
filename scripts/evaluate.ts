import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runChecks } from "../lib/checks";
import { processDocument, RateLimitError } from "../lib/extract";
import { SAMPLES } from "../lib/samples";
import { FIELD_NAMES, type ProcessedDocument } from "../lib/schema";

const root = path.join(import.meta.dirname, "..");
const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function read(file: string): Promise<ProcessedDocument> {
  const bytes = new Uint8Array(await readFile(path.join(root, "public/samples", file)));
  for (let tries = 0; ; tries++) {
    try {
      return await processDocument(bytes.slice());
    } catch (error) {
      if (!(error instanceof RateLimitError) || tries >= 4 || error.retryAfterSeconds > 120) throw error;
      console.log(`  Limit reached, waiting ${error.retryAfterSeconds} seconds`);
      await wait(error.retryAfterSeconds);
    }
  }
}

const same = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string"
    ? a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase()
    : a === b;

async function main() {
  let right = 0, all = 0, caught = 0, planted = 0, falseAlarms = 0, failed = 0;
  await mkdir(path.join(root, "data/recorded"), { recursive: true });

  for (const sample of SAMPLES) {
    console.log(`\n${sample.title}`);
    let doc: ProcessedDocument;
    try {
      doc = await read(sample.file);
    } catch (error) {
      failed++;
      all += FIELD_NAMES.length + sample.lineItems.length * 4;
      planted += sample.expectedFlags.length;
      console.log(`  FAILED: ${(error as Error).message}`);
      continue;
    }
    const compare = (name: string, got: unknown, expected: unknown) => {
      all++;
      if (same(got, expected)) right++;
      else console.log(`  Wrong ${name}: got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
    };
    for (const f of FIELD_NAMES) compare(f, doc.extraction[f].value, sample.fields[f]);
    sample.lineItems.forEach((line, i) => {
      for (const key of ["description", "quantity", "unitPrice", "amount"] as const) {
        compare(`line ${i + 1} ${key}`, doc.extraction.lineItems[i]?.[key], line[key]);
      }
    });
    if (doc.extraction.lineItems.length > sample.lineItems.length) console.log("  Extra line items were added");

    const checks = runChecks(doc.extraction, doc.text);
    const flagged = [
      ...FIELD_NAMES.filter((f) => checks.fields[f].status === "check"),
      ...checks.lines.flatMap((l, i) => (l.status === "check" ? [`line ${i + 1}`] : [])),
    ];
    planted += sample.expectedFlags.length;
    caught += sample.expectedFlags.filter((f) => flagged.includes(f as never)).length;
    const extra = flagged.filter((f) => !sample.expectedFlags.includes(f));
    falseAlarms += extra.length;
    console.log(`  Flagged: ${flagged.join(", ") || "nothing"}${extra.length ? ` (not expected: ${extra.join(", ")})` : ""}`);

    // The page shows these saved answers, so opening a sample costs nothing.
    await writeFile(path.join(root, "data/recorded", `${sample.id}.json`), JSON.stringify(doc, null, 1));
  }

  console.log(`
Values read correctly: ${right} of ${all}
Planted problems flagged: ${caught} of ${planted}
Unexpected flags: ${falseAlarms}
Documents that failed: ${failed} of ${SAMPLES.length}`);
  if (failed) process.exitCode = 1;
}

main();
