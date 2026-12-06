/**
 * Schemas shared by the extractor, the app, the CSV writer and the tests.
 * Pure TypeScript: no React, no DOM, no Node APIs.
 */
import { z } from "zod";

export const PROVIDERS = ["KE", "LESCO", "IESCO"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const CHARGE_TYPES = [
  "energy",
  "fixed",
  "fpa",
  "quarterly_adjustment",
  "surcharge",
  "meter_rent",
  "subsidy",
  "other",
] as const;
export type ChargeType = (typeof CHARGE_TYPES)[number];

export const TAX_TYPES = ["gst", "electricity_duty", "income_tax", "municipal_tax", "other_tax"] as const;
export type TaxType = (typeof TAX_TYPES)[number];

/* ------------------------------------------------------------------ */
/* RawExtraction: what the vision model returns (printed strings)      */
/* ------------------------------------------------------------------ */

const nstr = z.string().nullable();
const printedIso = z.object({ printed: nstr, iso: nstr });

/** Lenient enum: unknown values from the model become "other"/"other_tax" instead of failing. */
const chargeType = z.string().transform((v): ChargeType => {
  const s = v.trim().toLowerCase();
  return (CHARGE_TYPES as readonly string[]).includes(s) ? (s as ChargeType) : "other";
});
const taxType = z.string().transform((v): TaxType => {
  const s = v.trim().toLowerCase();
  return (TAX_TYPES as readonly string[]).includes(s) ? (s as TaxType) : "other_tax";
});
const provider = z
  .string()
  .nullable()
  .transform((v): Provider | null => {
    if (!v) return null;
    const s = v.trim().toUpperCase().replace(/[^A-Z]/g, "");
    if (s === "KE" || s === "KELECTRIC" || s === "KESC") return "KE";
    if (s === "LESCO") return "LESCO";
    if (s === "IESCO") return "IESCO";
    return null;
  });

export const RawExtractionSchema = z.object({
  is_electricity_bill: z.boolean(),
  provider,
  tariff: nstr,
  sanctioned_load: nstr,
  bill_month: printedIso,
  reading_date: printedIso,
  issue_date: printedIso,
  due_date: printedIso,
  previous_reading: nstr,
  current_reading: nstr,
  multiplying_factor: nstr,
  units_consumed: nstr,
  charges: z.array(z.object({ label: z.string(), amount: z.string(), type: chargeType })),
  total_charges: nstr,
  taxes: z.array(z.object({ label: z.string(), amount: z.string(), type: taxType })),
  taxes_only_combined: z.boolean(),
  total_taxes: nstr,
  current_bill: nstr,
  arrears: nstr,
  payable_within_due_date: nstr,
  payable_after_due_date: z.array(z.string()),
  history: z.array(
    z.object({
      month: z.object({ printed: z.string(), iso: nstr }),
      units: nstr,
      amount: nstr,
      payment: nstr,
    }),
  ),
  other_printed: z.array(z.object({ label: z.string(), value: z.string() })),
  transcript: z.string(),
  unreadable: z.array(z.string()),
  notes: z.string(),
});
export type RawExtraction = z.output<typeof RawExtractionSchema>;

/**
 * Hand-written JSON Schema for OpenRouter `response_format: json_schema, strict: true`.
 * Written by hand (not generated) so it stays inside the strict-mode subset every
 * provider accepts: all keys required, additionalProperties false, nullability via type arrays.
 */
const S = (t: string | string[], extra: Record<string, unknown> = {}) => ({ type: t, ...extra });
const nullableStr = S(["string", "null"]);
const pi = {
  type: "object",
  additionalProperties: false,
  required: ["printed", "iso"],
  properties: { printed: nullableStr, iso: nullableStr },
};
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const RAW_EXTRACTION_JSON_SCHEMA = obj({
  is_electricity_bill: S("boolean"),
  provider: S(["string", "null"], { enum: ["KE", "LESCO", "IESCO", null] }),
  tariff: nullableStr,
  sanctioned_load: nullableStr,
  bill_month: pi,
  reading_date: pi,
  issue_date: pi,
  due_date: pi,
  previous_reading: nullableStr,
  current_reading: nullableStr,
  multiplying_factor: nullableStr,
  units_consumed: nullableStr,
  charges: S("array", {
    items: obj({ label: S("string"), amount: S("string"), type: S("string", { enum: [...CHARGE_TYPES] }) }),
  }),
  total_charges: nullableStr,
  taxes: S("array", {
    items: obj({ label: S("string"), amount: S("string"), type: S("string", { enum: [...TAX_TYPES] }) }),
  }),
  taxes_only_combined: S("boolean"),
  total_taxes: nullableStr,
  current_bill: nullableStr,
  arrears: nullableStr,
  payable_within_due_date: nullableStr,
  payable_after_due_date: S("array", { items: S("string") }),
  history: S("array", {
    items: obj({
      month: obj({ printed: S("string"), iso: nullableStr }),
      units: nullableStr,
      amount: nullableStr,
      payment: nullableStr,
    }),
  }),
  other_printed: S("array", { items: obj({ label: S("string"), value: S("string") }) }),
  transcript: S("string"),
  unreadable: S("array", { items: S("string") }),
  notes: S("string"),
});

/* ------------------------------------------------------------------ */
/* Level 1: exact challenge schema, fixed key order                    */
/* ------------------------------------------------------------------ */

const nnum = z.number().nullable();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

export const Level1Schema = z
  .object({
    provider: z.enum(PROVIDERS).nullable(),
    tariff: z.string().nullable(),
    sanctioned_load_kw: nnum,
    bill_month: z.string().regex(/^\d{4}-\d{2}$/).nullable(),
    reading_date: isoDate,
    issue_date: isoDate,
    due_date: isoDate,
    previous_reading: nnum,
    current_reading: nnum,
    units_consumed: nnum,
    charges: z.array(z.object({ type: z.enum(CHARGE_TYPES), amount: z.number() }).strict()),
    total_charges: nnum,
    taxes: z.array(z.object({ type: z.enum(TAX_TYPES), amount: z.number() }).strict()),
    total_taxes: nnum,
    current_bill: nnum,
    arrears: nnum,
    payable_within_due_date: nnum,
    payable_after_due_date: nnum,
  })
  .strict();
export type Level1 = z.infer<typeof Level1Schema>;

export const LEVEL1_KEYS = [
  "provider",
  "tariff",
  "sanctioned_load_kw",
  "bill_month",
  "reading_date",
  "issue_date",
  "due_date",
  "previous_reading",
  "current_reading",
  "units_consumed",
  "charges",
  "total_charges",
  "taxes",
  "total_taxes",
  "current_bill",
  "arrears",
  "payable_within_due_date",
  "payable_after_due_date",
] as const satisfies readonly (keyof Level1)[];

export function emptyLevel1(): Level1 {
  return {
    provider: null,
    tariff: null,
    sanctioned_load_kw: null,
    bill_month: null,
    reading_date: null,
    issue_date: null,
    due_date: null,
    previous_reading: null,
    current_reading: null,
    units_consumed: null,
    charges: [],
    total_charges: null,
    taxes: [],
    total_taxes: null,
    current_bill: null,
    arrears: null,
    payable_within_due_date: null,
    payable_after_due_date: null,
  };
}

/** Rebuild with the fixed key order (and item key order) so JSON.stringify is deterministic. */
export function orderLevel1(l: Level1): Level1 {
  const out = {} as Record<string, unknown>;
  for (const k of LEVEL1_KEYS) {
    if (k === "charges" || k === "taxes") {
      out[k] = l[k].map((i) => ({ type: i.type, amount: i.amount }));
    } else {
      out[k] = l[k] ?? null;
    }
  }
  return out as Level1;
}

/** One-line JSON exactly as the CSV expects. */
export function level1ToJson(l: Level1): string {
  return JSON.stringify(orderLevel1(l));
}

/* ------------------------------------------------------------------ */
/* Checks and BillFacts                                                */
/* ------------------------------------------------------------------ */

export type CheckId = "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7" | "C8";
export type CheckStatus = "pass" | "fail" | "skipped";
export interface Check {
  id: CheckId;
  title: string;
  status: CheckStatus;
  detail: string;
  fields: (keyof Level1)[];
}

export interface HistoryRow {
  month: string | null; // YYYY-MM
  monthLabel: string;
  units: number | null;
  amount: number | null;
  /** Amount paid that month, if the history table prints a payment column. */
  payment?: number | null;
}

export interface BillFacts {
  id: string; // image hash
  fileName: string;
  imageHash: string;
  level1: Level1;
  labels: { charges: string[]; taxes: string[] };
  taxesCombined: boolean;
  multiplyingFactor: number | null;
  history: HistoryRow[];
  otherPrinted: { label: string; value: string }[];
  transcript: string;
  checks: Check[];
  unreadable: string[];
  notes: string;
  isElectricityBill: boolean;
  reread: { fields: string[]; accepted: string[] } | null;
  votes: number;
  model: string;
  extractedAt: string;
  usage?: { promptTokens: number; completionTokens: number; costUsd?: number };
}
