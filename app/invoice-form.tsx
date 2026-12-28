"use client";

import type { CheckResults, Result } from "@/lib/checks";
import { FIELD_NAMES, LABELS, MONEY_FIELDS, type Extraction, type FieldName, type LineItem } from "@/lib/schema";

type Props = {
  extraction: Extraction;
  checks: CheckResults;
  onFocusField: (field: FieldName | null) => void;
  onChangeField: (field: FieldName, value: string | number | null) => void;
  onChangeLine: (index: number, change: Partial<LineItem>) => void;
  onAccept: (key: string) => void;
};

const isMoney = (f: FieldName) => (MONEY_FIELDS as readonly string[]).includes(f);

const show = (value: string | number | null, money: boolean) =>
  value === null ? "" : typeof value === "number" && money ? value.toFixed(2) : String(value);

/** Saves on blur or Enter. A number that can't be read is put back as it was. */
function ValueInput(props: {
  value: string | number | null;
  numeric: boolean;
  money?: boolean;
  label: string;
  describedBy?: string;
  className: string;
  onFocus?: () => void;
  onCommit: (value: string | number | null) => void;
}) {
  const initial = show(props.value, props.money ?? false);
  return (
    <input
      key={initial}
      defaultValue={initial}
      aria-label={props.label}
      aria-describedby={props.describedBy}
      inputMode={props.numeric ? "decimal" : undefined}
      className={`h-10 w-full min-w-0 border px-2 ${props.numeric ? "text-right tabular-nums" : ""} ${props.className}`}
      onFocus={props.onFocus}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const typed = e.currentTarget.value.trim();
        if (typed === initial) return;
        if (!props.numeric || typed === "") return props.onCommit(typed || null);
        const n = Number(typed.replaceAll(",", ""));
        if (Number.isFinite(n)) props.onCommit(n);
        else e.currentTarget.value = initial;
      }}
    />
  );
}

const boxStyle = (r: Result) => (r.status === "check" ? "border-ink bg-marker-soft" : "border-rule bg-paper");

function Reasons({ id, result, onAccept, name }: { id: string; result: Result; onAccept: () => void; name: string }) {
  if (result.status !== "check") return null;
  return (
    <div id={id} className="mt-1.5 border-l-4 border-marker pl-3">
      {result.reasons.map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
      <button type="button" onClick={onAccept} className="cursor-pointer font-semibold underline" aria-label={`Keep ${name} as it is`}>
        Keep as it is
      </button>
    </div>
  );
}

const STATUS_TEXT: Record<Result["status"], string> = {
  confirmed: "Confirmed",
  unconfirmed: "Compare with picture",
  check: "Check this",
  empty: "Not on document",
};

export function InvoiceForm({ extraction, checks, onFocusField, onChangeField, onChangeLine, onAccept }: Props) {
  return (
    <div>
      <div className="border-t border-ink">
        {FIELD_NAMES.map((f) => {
          const result = checks.fields[f];
          return (
            <div key={f} className="border-b border-rule py-2.5">
              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)_11rem]">
                <span className="font-semibold">{LABELS[f]}</span>
                <ValueInput
                  value={extraction[f].value}
                  numeric={isMoney(f)}
                  money
                  label={LABELS[f]}
                  describedBy={result.status === "check" ? `why-${f}` : undefined}
                  className={boxStyle(result)}
                  onFocus={() => onFocusField(f)}
                  onCommit={(value) => onChangeField(f, value)}
                />
                <span
                  className={`col-start-2 text-sm sm:col-start-3 ${
                    result.status === "check" ? "font-bold" : result.status === "confirmed" ? "text-pass" : "text-muted"
                  }`}
                >
                  {STATUS_TEXT[result.status]}
                </span>
              </div>
              <Reasons id={`why-${f}`} result={result} name={LABELS[f]} onAccept={() => onAccept(f)} />
            </div>
          );
        })}
      </div>

      <h3 className="mt-8 text-xl font-bold">Line items</h3>
      {extraction.lineItems.length === 0 ? (
        <p className="mt-2 text-muted">No line items were found.</p>
      ) : (
        <ol className="mt-2 border-t border-ink">
          {extraction.lineItems.map((line, i) => {
            const result = checks.lines[i];
            const name = `line ${i + 1}`;
            return (
              <li key={i} className="border-b border-rule py-3">
                <ValueInput
                  value={line.description}
                  numeric={false}
                  label={`Description, ${name}`}
                  className={boxStyle(result)}
                  onCommit={(v) => onChangeLine(i, { description: String(v ?? "") })}
                />
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(["quantity", "unitPrice", "amount"] as const).map((key) => {
                    const label = { quantity: "Quantity", unitPrice: "Unit price", amount: "Amount" }[key];
                    return (
                      <div key={key}>
                        <span className="text-sm text-muted">{label}</span>
                        <ValueInput
                          value={line[key]}
                          numeric
                          money={key !== "quantity"}
                          label={`${label}, ${name}`}
                          className={boxStyle(result)}
                          onCommit={(v) => onChangeLine(i, { [key]: v as number | null })}
                        />
                      </div>
                    );
                  })}
                </div>
                <Reasons id={`why-line-${i}`} result={result} name={name} onAccept={() => onAccept(`line-${i}`)} />
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
