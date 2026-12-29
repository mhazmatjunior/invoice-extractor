import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { countFlags, runChecks } from "../lib/checks";
import { processDocument, RateLimitError } from "../lib/extract";
import { countUpload, uploadsEnabled } from "../lib/limits";
import { readDocument } from "../lib/read-document";
import { SAMPLES } from "../lib/samples";
import { FIELD_NAMES } from "../lib/schema";
import { perfectAnswer } from "./helpers";

const file = (name: string) => new Uint8Array(readFileSync(`public/samples/${name}`));
const sample = (id: string) => SAMPLES.find((s) => s.id === id)!;
async function textOf(id: string) {
  const doc = await readDocument(file(sample(id).file));
  assert.equal(doc.kind, "text");
  return doc.kind === "text" ? doc.text : "";
}

// A stand-in for the LLM and for Redis, so the tests need no keys.
let reply: { status: number; body: unknown; headers?: Record<string, string> };
let requests: { url: string; body: any }[] = [];
const counters = new Map<string, number>();
let redisBroken = false;
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    const body = JSON.parse(raw);
    if (req.url === "/redis/pipeline") {
      if (redisBroken) return res.writeHead(401).end(JSON.stringify({ error: "WRONGPASS" }));
      const out = body.map(([command, key]: string[]) => {
        if (command.toUpperCase() === "INCR") counters.set(key, (counters.get(key) ?? 0) + 1);
        return { result: command.toUpperCase() === "INCR" ? counters.get(key) : 1 };
      });
      return res.end(JSON.stringify(out));
    }
    requests.push({ url: req.url!, body });
    res.writeHead(reply.status, { "Content-Type": "application/json", ...reply.headers });
    res.end(JSON.stringify(reply.body));
  });
});
const answer = (content: unknown) => ({
  status: 200,
  body: { choices: [{ message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] },
});

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  process.env.LLM_API_KEY = "test";
  process.env.LLM_BASE_URL = `http://127.0.0.1:${port}/v1`;
  process.env.REDIS_TEST = `http://127.0.0.1:${port}/redis`;
});
after(() => server.close());

for (const s of SAMPLES) {
  test(`flags exactly the planted problems: ${s.title}`, async () => {
    const doc = await readDocument(file(s.file));
    const text = doc.kind === "text" ? doc.text : null;
    const result = runChecks(perfectAnswer(s, text ?? ""), text);
    const flagged = FIELD_NAMES.filter((f) => result.fields[f].status === "check");
    assert.deepEqual(flagged.sort(), [...s.expectedFlags].sort(), JSON.stringify(result.fields, null, 1));
    assert.equal(countFlags(result), s.expectedFlags.length);
  });
}

test("flags a value the model made up", async () => {
  const text = await textOf("clean");
  const e = perfectAnswer(sample("clean"), text);
  e.invoiceNumber = { value: "HP-99999", source: "HP-99999" };
  assert.equal(runChecks(e, text).fields.invoiceNumber.status, "check");
  e.invoiceNumber = { value: "HP-99999", source: "HP-20418" };
  assert.match(runChecks(e, text).fields.invoiceNumber.reasons[0], /HP-20418/);
});

test("flags a misread amount, even with a real quote", async () => {
  const text = await textOf("clean");
  const e = perfectAnswer(sample("clean"), text);
  e.lineItems[0].amount = 701;
  e.tax.value = 250;
  const r = runChecks(e, text);
  assert.equal(r.lines[0].status, "check");
  assert.equal(r.fields.tax.status, "check");
  assert.equal(r.fields.total.status, "check");
});

test("a scan is only confirmed where the arithmetic proves it", () => {
  const r = runChecks(perfectAnswer(sample("scan"), ""), null);
  assert.equal(r.fields.total.status, "confirmed");
  assert.equal(r.fields.supplierName.status, "unconfirmed");
});

test("accepts prices that already include tax", async () => {
  const text = await textOf("clean");
  const e = perfectAnswer(sample("clean"), text);
  Object.assign(e, { subtotal: { value: null, source: null }, discount: { value: null, source: null }, shipping: { value: null, source: null } });
  e.total = { value: 1091, source: "£1,091.00" };
  assert.equal(runChecks(e, text).fields.total.status, "confirmed");
});

test("a person's correction clears the flag and the total is checked again", async () => {
  const text = await textOf("wrong-total");
  const e = perfectAnswer(sample("wrong-total"), text);
  assert.equal(runChecks(e, text).fields.total.status, "check");
  e.total.value = 741.6;
  assert.equal(runChecks(e, text, new Set(["total"])).fields.total.status, "confirmed");
});

test("sends text to the text model and scans to the vision model", async () => {
  requests = [];
  reply = answer(perfectAnswer(sample("clean"), await textOf("clean")));
  assert.equal((await processDocument(file("clean.pdf"))).extraction.total.value, 1230);
  assert.match(requests[0].body.messages[1].content, /Harbourline/);
  const scan = await processDocument(file("scan.pdf"));
  assert.equal(scan.text, null);
  assert.equal(scan.pages.length, 1);
  assert.equal(requests[1].body.model, "qwen/qwen3.8-27b");
  assert.match(requests[1].body.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
});

test("retries a broken answer once, then gives up", async () => {
  requests = [];
  reply = answer("not json");
  await assert.rejects(processDocument(file("clean.pdf")), /could not be read reliably/);
  assert.equal(requests.length, 2);
});

test("passes on the wait time when the AI limit is reached", async () => {
  reply = { status: 429, body: {}, headers: { "retry-after": "17" } };
  await assert.rejects(processDocument(file("clean.pdf")), (e) => e instanceof RateLimitError && e.retryAfterSeconds === 17);
});

test("rejects files that are not what they claim", async () => {
  await assert.rejects(readDocument(new TextEncoder().encode("<script>")), /Use a PDF/);
  await assert.rejects(readDocument(new TextEncoder().encode("%PDF-1.7 broken")), /could not be opened/);
  await assert.rejects(readDocument(new Uint8Array([0xff, 0xd8, 0xff, 0, 1])), /could not be opened/);
  await assert.rejects(readDocument(new Uint8Array()), /empty/);
});

test("online, uploads stay off without a counter and stop at the limits", async () => {
  process.env.PUBLIC_DEMO = "1";
  assert.equal(uploadsEnabled(), false);
  await assert.rejects(countUpload("1.1.1.1"), /Uploads are off/);

  process.env.UPSTASH_REDIS_REST_URL = process.env.REDIS_TEST;
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  process.env.UPLOADS_PER_VISITOR_PER_DAY = "2";
  process.env.UPLOADS_PER_DAY = "3";
  await countUpload("1.1.1.1");
  await countUpload("1.1.1.1");
  await assert.rejects(countUpload("1.1.1.1"), /today’s uploads/);
  await countUpload("2.2.2.2"); // the blocked try above did not use up the shared limit
  await assert.rejects(countUpload("3.3.3.3"), /upload limit/);
  delete process.env.PUBLIC_DEMO;
});

test("if the counter breaks, uploads are refused instead of unlimited", async () => {
  redisBroken = true;
  await assert.rejects(countUpload("4.4.4.4"), /not available right now/);
  redisBroken = false;
});
