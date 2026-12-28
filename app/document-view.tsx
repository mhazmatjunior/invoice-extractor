"use client";

import { useEffect, useRef } from "react";
import type { CheckResults } from "@/lib/checks";
import { findQuote } from "@/lib/readings";
import { FIELD_NAMES, type Extraction, type FieldName } from "@/lib/schema";

type Props = {
  text: string | null;
  extraction: Extraction;
  checks: CheckResults;
  active: FieldName | null;
  pages: string[];
};

/** Splits the text wherever a highlight starts or ends, so overlapping quotes still work. */
function split(text: string, marks: { field: FieldName; start: number; end: number }[]) {
  const edges = [...new Set([0, text.length, ...marks.flatMap((m) => [m.start, m.end])])].sort((a, b) => a - b);
  return edges.slice(0, -1).map((start, i) => ({
    text: text.slice(start, edges[i + 1]),
    start,
    fields: marks.filter((m) => m.start <= start && m.end >= edges[i + 1]).map((m) => m.field),
  }));
}

export function DocumentView({ text, extraction, checks, active, pages }: Props) {
  const activeMark = useRef<HTMLElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup function.
    activeMark.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (text === null) {
    return pages.map((page, i) => (
      // eslint-disable-next-line @next/next/no-img-element
      <img key={i} src={page} alt={`Page ${i + 1} of the invoice`} className="mb-3 w-full border border-rule" />
    ));
  }

  const marks = FIELD_NAMES.flatMap((field) => {
    const { source } = extraction[field];
    const found = source && (field === active || checks.fields[field].status === "check") ? findQuote(text, source) : null;
    return found ? [{ field, start: found[0], end: found[1] }] : [];
  });

  return (
    <div className="max-h-[44rem] overflow-auto border border-rule bg-paper p-5 leading-relaxed break-words whitespace-pre-wrap">
      {split(text, marks).map((part) => {
        if (part.fields.length === 0) return part.text;
        const isActive = active !== null && part.fields.includes(active);
        return (
          <mark
            key={part.start}
            ref={isActive ? activeMark : undefined}
            className={`bg-marker px-0.5 text-ink ${isActive ? "font-bold outline-2 outline-ink" : ""}`}
          >
            {part.text}
          </mark>
        );
      })}
    </div>
  );
}
