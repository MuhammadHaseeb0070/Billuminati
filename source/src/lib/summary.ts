/**
 * The bill statement, built by code (no AI): the same items in the same order on every bill.
 * Anything not printed comes back as null and is shown as "Not on this bill" in its usual place.
 */
import { computeMetrics, metricValue } from "@/core/metrics";
import type { BillFacts, Check } from "@/core/schema";
import { runChecks } from "@/core/validate";
import { formatAmount, formatDate, formatNumber } from "./format";

const rs = (n: number) => `PKR ${formatAmount(n)}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Meaning of a value's colour. Only money lost/owed is "owe", only money in your favour is "credit". */
export type Tone = "plain" | "owe" | "credit";

/** Checks are re-run on display so older saved bills get today's rules. */
export function freshChecks(f: BillFacts): Check[] {
  return runChecks(f.level1, f.multiplyingFactor);
}

/* ---------- 1. Pay ---------- */
export interface PayInfo {
  /** "pay" a positive amount, "nothing" when a credit covers it, "unknown" when not printed. */
  kind: "pay" | "nothing" | "unknown";
  amount: number | null;
  due: string | null;
  late: number | null;
  lateExtra: number | null;
  credit: number | null;
}
export function payInfo(f: BillFacts): PayInfo {
  const l = f.level1;
  const p = l.payable_within_due_date;
  const late = l.payable_after_due_date;
  const lateExtra = p !== null && late !== null && late > p ? r2(late - p) : null;
  const credit = p !== null && p < 0 ? -p : l.arrears !== null && l.arrears <= -1 && p !== null && p < 1 ? -l.arrears : null;
  return { kind: p === null ? "unknown" : p < 1 ? "nothing" : "pay", amount: p, due: l.due_date, late: p !== null && p < 1 ? null : late, lateExtra, credit };
}

/* ---------- 2. At a glance: six fixed tiles ---------- */
export interface Tile {
  key: "units" | "bill" | "taxes" | "earlier" | "readings" | "tariff";
  label: string;
  value: string | null;
  note: string | null;
  tone: Tone;
  source: string;
}
export function usageCompare(f: BillFacts): { pct: number; avg: number; months: number } | null {
  const m = computeMetrics(f);
  const avg = metricValue(m, "history_average_units");
  const pct = metricValue(m, "current_units_vs_history_average_pct");
  const months = metricValue(m, "history_months_count");
  if (avg === null || pct === null || !months) return null;
  return { pct, avg, months };
}
function compareText(c: { pct: number; avg: number }): string {
  if (Math.abs(c.pct) < 5) return `About your usual ${Math.round(c.avg)}`;
  return `${Math.round(Math.abs(c.pct))}% ${c.pct > 0 ? "more" : "less"} than usual (${Math.round(c.avg)})`;
}

export function glanceTiles(f: BillFacts): Tile[] {
  const l = f.level1;
  const cmp = usageCompare(f);
  const taxShare = l.total_taxes !== null && l.current_bill ? Math.round((l.total_taxes / l.current_bill) * 100) : null;
  const a = l.arrears;
  return [
    { key: "units", label: "Units used", value: l.units_consumed !== null ? formatNumber(l.units_consumed) : null, note: cmp ? compareText(cmp) : null, tone: "plain", source: "field:units_consumed" },
    { key: "bill", label: "This month's bill", value: l.current_bill !== null ? rs(l.current_bill) : null, note: "Electricity plus taxes", tone: "plain", source: "field:current_bill" },
    { key: "taxes", label: "Taxes", value: l.total_taxes !== null ? rs(l.total_taxes) : null, note: taxShare !== null && taxShare > 0 ? `${taxShare}% of this month's bill` : null, tone: "plain", source: "field:total_taxes" },
    {
      key: "earlier",
      label: "From earlier bills",
      value: a === null ? null : Math.abs(a) < 1 ? "Nothing" : rs(Math.abs(a)),
      note: a === null ? null : Math.abs(a) < 1 ? "No unpaid amount or credit" : a > 0 ? "Unpaid, added to this bill" : "Credit, taken off this bill",
      tone: a === null || Math.abs(a) < 1 ? "plain" : a > 0 ? "owe" : "credit",
      source: "field:arrears",
    },
    {
      key: "readings",
      label: "Meter reading",
      value: l.current_reading !== null ? formatNumber(l.current_reading) : null,
      note: [l.previous_reading !== null ? `Was ${formatNumber(l.previous_reading)}` : null, l.reading_date ? `read on ${formatDate(l.reading_date, { year: false })}` : null].filter(Boolean).join(", ") || null,
      tone: "plain",
      source: "field:current_reading",
    },
    {
      key: "tariff",
      label: "Tariff",
      value: l.tariff || null,
      note: l.sanctioned_load_kw !== null ? `${formatNumber(l.sanctioned_load_kw)} kW sanctioned load` : null,
      tone: "plain",
      source: "field:tariff",
    },
  ];
}

/* ---------- 3. Where the money goes ---------- */
export interface Part {
  key: "electricity" | "taxes" | "fpa" | "dues" | "other";
  label: string;
  value: number;
  tone: "ink" | "grey" | "light" | "owe";
}
export interface MoneySplit {
  parts: Part[];
  credit: number | null;
  total: number;
  /** "pay": parts make up the amount to pay. "covered": parts make up this month's bill, and a credit covers all of it. */
  kind: "pay" | "covered";
}
/** Splits the amount to pay into parts that add up to the printed payable (within PKR 1). Null if not possible. */
export function moneySplit(f: BillFacts): MoneySplit | null {
  const l = f.level1;
  const charges = l.total_charges ?? (l.charges.length ? r2(l.charges.reduce((s, c) => s + c.amount, 0)) : null);
  const taxes = l.total_taxes ?? (l.taxes.length ? r2(l.taxes.reduce((s, t) => s + t.amount, 0)) : null);
  const pay = l.payable_within_due_date;
  if (charges === null || taxes === null || pay === null || charges <= 0 || taxes < 0) return null;
  const parts: Part[] = [
    { key: "electricity", label: "Electricity", value: charges, tone: "ink" },
    { key: "taxes", label: "Taxes", value: taxes, tone: "grey" },
  ];
  if (pay < 1) {
    // Nothing payable: show what this month's bill is made of; the credit covers it.
    const bill = l.current_bill;
    if (bill === null || Math.abs(bill - charges - taxes) >= Math.max(1, bill * 0.005)) return null;
    return { parts, credit: null, total: bill, kind: "covered" };
  }
  const a = l.arrears ?? 0;
  if (a >= 1) parts.push({ key: "dues", label: "Unpaid from earlier bills", value: a, tone: "owe" });
  const credit = a <= -1 ? -a : null;
  let rest = r2(pay - parts.reduce((s, p) => s + p.value, 0) + (credit ?? 0));
  if (rest >= 1) {
    const fpa = r2(l.charges.filter((c) => c.type === "fpa").reduce((s, c) => s + c.amount, 0));
    const isFpa = fpa > 0 && Math.abs(rest - fpa) <= Math.max(1, fpa * 0.01);
    parts.splice(2, 0, { key: isFpa ? "fpa" : "other", label: isFpa ? "Fuel adjustment (FPA), billed separately" : "Other amounts on the bill", value: isFpa ? fpa : rest, tone: "light" });
    rest = 0;
  }
  if (Math.abs(rest) >= 1) return null; // parts don't explain the payable: don't draw a misleading bar
  return { parts, credit, total: pay, kind: "pay" };
}

/* ---------- 4. Usage ---------- */
export function usageSentence(f: BillFacts): string | null {
  const u = f.level1.units_consumed;
  const c = usageCompare(f);
  if (u === null || !c) return null;
  const how = Math.abs(c.pct) < 5 ? "about the same as" : `${Math.round(Math.abs(c.pct))}% ${c.pct > 0 ? "more than" : "less than"}`;
  return `${formatNumber(u)} units this month, ${how} your ${c.months}-month average of ${Math.round(c.avg)}.`;
}
