import { z } from "zod";

export const TEXT_FIELDS = [
  "supplierName", "customerName", "invoiceNumber", "purchaseOrder", "issueDate", "dueDate", "currency",
] as const;
export const MONEY_FIELDS = ["subtotal", "discount", "shipping", "tax", "total"] as const;

export type TextField = (typeof TEXT_FIELDS)[number];
export type MoneyField = (typeof MONEY_FIELDS)[number];
export type FieldName = TextField | MoneyField;

export const FIELD_NAMES: readonly FieldName[] = [...TEXT_FIELDS, ...MONEY_FIELDS];

export const LABELS: Record<FieldName, string> = {
  supplierName: "Supplier",
  customerName: "Customer",
  invoiceNumber: "Invoice number",
  purchaseOrder: "Purchase order",
  issueDate: "Invoice date",
  dueDate: "Due date",
  currency: "Currency",
  subtotal: "Subtotal",
  discount: "Discount",
  shipping: "Shipping",
  tax: "Tax",
  total: "Total",
};

const source = z.string().nullable();
const textField = z.object({ value: z.string().nullable(), source });
const moneyField = z.object({ value: z.number().nullable(), source });

export const lineItemSchema = z.object({
  description: z.string(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  amount: z.number().nullable(),
});

export const extractionSchema = z.object({
  isInvoice: z.boolean(),
  supplierName: textField,
  customerName: textField,
  invoiceNumber: textField,
  purchaseOrder: textField,
  issueDate: textField,
  dueDate: textField,
  currency: textField,
  subtotal: moneyField,
  discount: moneyField,
  shipping: moneyField,
  tax: moneyField,
  total: moneyField,
  lineItems: z.array(lineItemSchema),
});

export type Extraction = z.infer<typeof extractionSchema>;
export type LineItem = z.infer<typeof lineItemSchema>;

export type ProcessedDocument = {
  extraction: Extraction;
  /** Text of the document, or null when it was read from a picture. */
  text: string | null;
  /** Pictures of the pages, only when there is no text to show. */
  pages: string[];
  model: string;
};

// Strict structured output needs every property listed as required, and nullable written as a type list.
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const nullable = (type: "string" | "number") => ({ type: [type, "null"] });

export const extractionJsonSchema = object({
  isInvoice: { type: "boolean" },
  ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, object({ value: nullable("string"), source: nullable("string") })])),
  ...Object.fromEntries(MONEY_FIELDS.map((f) => [f, object({ value: nullable("number"), source: nullable("string") })])),
  lineItems: {
    type: "array",
    items: object({
      description: { type: "string" },
      quantity: nullable("number"),
      unitPrice: nullable("number"),
      amount: nullable("number"),
    }),
  },
});
