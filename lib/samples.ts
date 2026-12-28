import samplesJson from "@/data/samples.json";
import type { FieldName, LineItem } from "./schema";

export type Sample = {
  id: string;
  title: string;
  note: string;
  file: string;
  /** The right answers, known because these invoices were made for this project. */
  fields: Record<FieldName, string | number | null>;
  lineItems: LineItem[];
  expectedFlags: string[];
};

export const SAMPLES = samplesJson as Sample[];
