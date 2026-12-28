"use client";

import { useRef, useState } from "react";
import { countFlags, runChecks } from "@/lib/checks";
import { toCsv, toSheets, type ExportItem } from "@/lib/export";
import type { Extraction, FieldName, LineItem, ProcessedDocument } from "@/lib/schema";
import { DocumentView } from "./document-view";
import { InvoiceForm } from "./invoice-form";

export type SampleLink = { id: string; title: string; note: string; file: string; recorded: ProcessedDocument | null };

type Item = { key: string; name: string; url: string } & (
  | { state: "reading" }
  | { state: "failed"; error: string }
  | { state: "done"; doc: ProcessedDocument; accepted: ReadonlySet<string> }
);
type DoneItem = Extract<Item, { state: "done" }>;

const MAX_BYTES = 4 * 1024 * 1024;

function save(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function readFile(file: File): Promise<ProcessedDocument> {
  if (file.size > MAX_BYTES) throw new Error("The file is over 4 MB.");
  const body = new FormData();
  body.set("file", file);
  const response = await fetch("/api/extract", { method: "POST", body }).catch(() => {
    throw new Error("The connection was lost. Try again.");
  });
  const data = await response.json().catch(() => ({ error: "Something went wrong while reading this file." }));
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function Workspace({ samples, canUpload }: { samples: SampleLink[]; canUpload: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [active, setActive] = useState<FieldName | null>(null);
  const [dragging, setDragging] = useState(false);
  const [exportError, setExportError] = useState(false);
  const nextId = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const select = (key: string) => {
    setSelected(key);
    setActive(null);
  };
  const replace = (key: string, change: (item: Item) => Item) =>
    setItems((list) => list.map((item) => (item.key === key ? change(item) : item)));

  function addFile(file: File) {
    const key = `file-${nextId.current++}`;
    const base = { key, name: file.name, url: URL.createObjectURL(file) };
    setItems((list) => [...list, { ...base, state: "reading" }]);
    select(key);
    // One at a time, because the AI service has a limit per minute.
    queue.current = queue.current.then(async () => {
      try {
        const doc = await readFile(file);
        replace(key, () => ({ ...base, state: "done", doc, accepted: new Set() }));
      } catch (error) {
        replace(key, () => ({ ...base, state: "failed", error: (error as Error).message }));
      }
    });
  }

  async function openSample(sample: SampleLink) {
    const key = `sample-${sample.id}`;
    if (items.some((i) => i.key === key)) return select(key);
    const url = `/samples/${sample.file}`;
    if (sample.recorded) {
      const doc = sample.recorded;
      setItems((list) => [...list, { key, name: sample.file, url, state: "done", doc, accepted: new Set() }]);
      return select(key);
    }
    const blob = await (await fetch(url)).blob();
    addFile(new File([blob], sample.file, { type: "application/pdf" }));
  }

  function edit(key: string, change: (e: Extraction) => Extraction, acceptedKey?: string) {
    replace(key, (item) =>
      item.state !== "done"
        ? item
        : {
            ...item,
            doc: { ...item.doc, extraction: change(item.doc.extraction) },
            accepted: acceptedKey ? new Set([...item.accepted, acceptedKey]) : item.accepted,
          },
    );
  }

  const done = items.filter((i): i is DoneItem => i.state === "done");
  const checked = new Map(done.map((i) => [i.key, runChecks(i.doc.extraction, i.doc.text, i.accepted)]));
  const exportItems: ExportItem[] = done.map((i) => ({
    name: i.name,
    extraction: i.doc.extraction,
    checks: checked.get(i.key)!,
  }));
  const current = items.find((i) => i.key === selected);
  const usableSamples = samples.filter((s) => s.recorded || canUpload);

  async function saveExcel() {
    setExportError(false);
    try {
      const { default: writeExcelFile } = await import("write-excel-file/browser");
      save(await writeExcelFile(toSheets(exportItems)).toBlob(), "invoices.xlsx");
    } catch (error) {
      console.error(error);
      setExportError(true);
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-8 sm:py-12">
      <h1 className="max-w-3xl text-4xl leading-tight font-extrabold tracking-tight text-balance sm:text-5xl">
        Turn invoices into a spreadsheet, and see which numbers to check
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted">
        AI copies the data. Then plain arithmetic and a comparison with the document decide what is safe to trust.
        Anything doubtful is <mark className="bg-marker px-1 text-ink">marked</mark> with the reason.
      </p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(canUpload);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (canUpload) [...e.dataTransfer.files].forEach(addFile);
          }}
          className={`flex min-h-40 flex-col justify-center border-2 border-dashed p-6 focus-within:outline-3 focus-within:outline-pass ${
            dragging ? "border-pass bg-paper" : "border-muted"
          } ${canUpload ? "cursor-pointer hover:bg-paper" : ""}`}
        >
          {canUpload ? (
            <>
              <span className="text-xl font-bold">Choose invoices, or drop them here</span>
              <span className="mt-1 text-muted">PDF, JPG, PNG or WebP, up to 4 MB each. Use up to 5 pages, or 2 if scanned.</span>
              <span className="mt-3 text-sm text-muted">
                Files go to an AI service to be read and are not saved by this app. Don’t upload confidential invoices to a demo.
              </span>
              <input
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                className="sr-only"
                onChange={(e) => {
                  [...(e.target.files ?? [])].forEach(addFile);
                  e.target.value = "";
                }}
              />
            </>
          ) : (
            <span className="text-lg">
              {usableSamples.length > 0
                ? "Uploads are off in this demo. Open one of the samples to see how it works."
                : "Add LLM_API_KEY to .env and restart the app to read invoices."}
            </span>
          )}
        </label>

        {usableSamples.length > 0 && (
          <section aria-label="Sample invoices">
            <h2 className="font-bold">Try a sample</h2>
            <ul className="mt-2 grid border-t border-rule sm:grid-cols-2 sm:gap-x-6">
              {usableSamples.map((s) => (
                <li key={s.id} className="border-b border-rule">
                  <button type="button" onClick={() => openSample(s)} className="group w-full cursor-pointer py-2 text-left">
                    <span className="block font-semibold underline group-hover:bg-marker">{s.title}</span>
                    <span className="block text-sm text-muted">{s.note}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {items.length > 0 && (
        <>
          <div className="mt-10 flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink">
            <nav aria-label="Open invoices" className="flex flex-wrap gap-x-1">
              {items.map((item) => {
                const flags = item.state === "done" ? countFlags(checked.get(item.key)!) : 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => select(item.key)}
                    aria-current={item.key === selected}
                    className={`cursor-pointer px-3 py-2 ${item.key === selected ? "bg-ink text-white" : "hover:bg-paper"}`}
                  >
                    {item.name}{" "}
                    {item.state === "reading" && "(reading)"}
                    {item.state === "failed" && "(failed)"}
                    {flags > 0 && <span className="ml-1 bg-marker px-1.5 font-bold text-ink">{flags} to check</span>}
                  </button>
                );
              })}
            </nav>
            {done.length > 0 && (
              <div className="flex gap-2 pb-2">
                <button type="button" onClick={saveExcel} className="h-10 cursor-pointer bg-pass px-4 font-semibold text-white hover:bg-ink">
                  Download Excel
                </button>
                <button
                  type="button"
                  onClick={() => save(new Blob([toCsv(exportItems)], { type: "text/csv;charset=utf-8" }), "invoices.csv")}
                  className="h-10 cursor-pointer border border-ink px-4 font-semibold hover:bg-paper"
                >
                  Download CSV
                </button>
              </div>
            )}
          </div>
          {exportError && <p role="alert" className="mt-3 font-semibold">The Excel file could not be made. Download the CSV instead.</p>}

          <div aria-live="polite">
            {current?.state === "reading" && <p className="mt-6 text-lg">Reading {current.name}. This usually takes a few seconds.</p>}
            {current?.state === "failed" && (
              <p className="mt-6 border-l-4 border-marker pl-4 text-lg">
                <strong>{current.name} was not read.</strong> {current.error}
              </p>
            )}
          </div>

          {current?.state === "done" && (
            <div className="mt-6 grid gap-8 lg:grid-cols-2">
              <section aria-label="Document" className="lg:sticky lg:top-6 lg:self-start">
                <div className="mb-2 flex items-baseline justify-between gap-4">
                  <h2 className="text-xl font-bold">{current.doc.text === null ? "The document" : "Text in the document"}</h2>
                  <a href={current.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                    Open original
                  </a>
                </div>
                <DocumentView
                  text={current.doc.text}
                  extraction={current.doc.extraction}
                  checks={checked.get(current.key)!}
                  active={active}
                  pages={current.doc.pages}
                />
                {current.doc.text === null && (
                  <p className="mt-2 text-muted">This was read from a picture. Compare names, dates and numbers with it.</p>
                )}
              </section>
              <section aria-label="Extracted data">
                <h2 className="mb-2 text-xl font-bold">What goes in the spreadsheet</h2>
                <InvoiceForm
                  key={current.key}
                  extraction={current.doc.extraction}
                  checks={checked.get(current.key)!}
                  onFocusField={setActive}
                  onChangeField={(f, value) => edit(current.key, (e) => ({ ...e, [f]: { ...e[f], value } }) as Extraction, f)}
                  onChangeLine={(index, change: Partial<LineItem>) =>
                    edit(
                      current.key,
                      (e) => ({ ...e, lineItems: e.lineItems.map((l, i) => (i === index ? { ...l, ...change } : l)) }),
                      `line-${index}`,
                    )
                  }
                  onAccept={(k) => edit(current.key, (e) => e, k)}
                />
              </section>
            </div>
          )}
        </>
      )}
    </main>
  );
}
