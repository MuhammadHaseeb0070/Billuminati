/**
 * Deterministic normaliser: printed strings from the model -> exact Level 1 values.
 * The model reads; this code decides numbers, signs, dates and enums. Fully unit-tested.
 */
import {
  type BillFacts,
  type HistoryRow,
  type Level1,
  type Provider,
  type RawExtraction,
  emptyLevel1,
  orderLevel1,
} from "./schema";

const EMPTY_TOKENS = new Set(["", "-", "--", "---", "—", "–", "n/a", "na", "nil", "null", "none", "x", "xx"]);

function isEmptyToken(s: string): boolean {
  return EMPTY_TOKENS.has(s.trim().toLowerCase());
}

/**
 * Amount string -> PKR number, or null.
 *   "Rs. 19,964" -> 19964   "38209CR" -> -38209   "(500)" -> -500   "-500" -> -500
 *   "3,430.24" -> 3430.24   "1,234/-" -> 1234     "DR 200" -> 200   "" / "-" / "N/A" -> null
 */
export function parseAmount(input: string | null | undefined): number | null {
  if (input == null) return null;
  let s = String(input).trim();
  if (isEmptyToken(s)) return null;
  s = s.replace(/[−‒–—]/g, "-"); // unicode minus/dashes

  let negative = false;
  if (/\bCR\b|\dCR\b|CR\d|^CR|CR$/i.test(s.replace(/\s+/g, " "))) negative = true;
  if (/^\(.*\)$/.test(s.replace(/\s/g, ""))) negative = true;

  s = s
    .replace(/\b(PKR|Rs\.?|Rupees?)\s*/gi, "")
    .replace(/Rs\.?/gi, "")
    .replace(/\b(CR|DR)\b/gi, "")
    .replace(/(CR|DR)$/i, "")
    .replace(/^(CR|DR)/i, "")
    .replace(/\/-$/, "")
    .replace(/[(),\s]/g, "");

  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    // some bills print a trailing minus for credits: 500-
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("+")) s = s.slice(1);

  const m = s.match(/\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  if (!Number.isFinite(n)) return null;
  if (n === 0) return 0;
  return negative ? -n : n;
}

/** Readings, units, factors: numbers as printed. A leading minus is kept (net-metering history can be negative). */
export function parseNumber(input: string | null | undefined): number | null {
  if (input == null) return null;
  let s = String(input).trim();
  if (isEmptyToken(s)) return null;
  s = s.replace(/[−–]/g, "-").replace(/[,\s]/g, "");
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** "3.00 kW" -> 3, "3" -> 3, "5000 W" -> 5, "1.5KW" -> 1.5 */
export function parseLoadKw(input: string | null | undefined): number | null {
  if (input == null) return null;
  const s = String(input).trim();
  if (isEmptyToken(s)) return null;
  const m = s.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(kw|w)?/i);
  if (!m) return null;
  let n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  const unit = (m[2] ?? "").toLowerCase();
  if (unit === "w" && n > 100) n = n / 1000;
  return n;
}

export function normalizeTariff(input: string | null | undefined): string | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/\s+/g, " ");
  return isEmptyToken(s) ? null : s;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function monthFromName(name: string): number | null {
  return MONTHS[name.toLowerCase()] ?? null;
}

function fullYear(y: string): number {
  const n = Number(y);
  return y.length <= 2 ? 2000 + n : n;
}

const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string | null {
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Day-first date parser for Pakistani bills. Returns YYYY-MM-DD or null. */
export function parsePrintedDate(input: string | null | undefined): string | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/\s+/g, " ");
  if (isEmptyToken(s)) return null;
  let m: RegExpMatchArray | null;

  // ISO yyyy-mm-dd
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return validYmd(+m[1], +m[2], +m[3]);
  // dd-MMM-yy / dd MMM yyyy / 22nd Sep 2026 / 22-Sept-2026 / 22 September, 2026
  if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-./]*([A-Za-z]{3,9})\.?[\s\-./,]*(\d{2}|\d{4})$/))) {
    const mon = monthFromName(m[2]);
    return mon ? validYmd(fullYear(m[3]), mon, +m[1]) : null;
  }
  // Sep 22, 2026 / September 22nd 2026
  if ((m = s.match(/^([A-Za-z]{3,9})\.?[\s\-]*(\d{1,2})(?:st|nd|rd|th)?,?[\s\-]*(\d{2}|\d{4})$/))) {
    const mon = monthFromName(m[1]);
    return mon ? validYmd(fullYear(m[3]), mon, +m[2]) : null;
  }
  // dd/mm/yy, dd.mm.yyyy, dd-mm-yyyy (day first)
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) return validYmd(fullYear(m[3]), +m[2], +m[1]);
  return null;
}

/** Bill month parser. Returns YYYY-MM or null. */
export function parsePrintedMonth(input: string | null | undefined): string | null {
  if (input == null) return null;
  const s = String(input).trim().replace(/\s+/g, " ");
  if (isEmptyToken(s)) return null;
  let m: RegExpMatchArray | null;
  const ym = (y: number, mo: number) => (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 ? `${y}-${pad(mo)}` : null);

  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})$/))) return ym(+m[1], +m[2]);
  if ((m = s.match(/^([A-Za-z]{3,9})\.?[\s\-'’/,]*(\d{2}|\d{4})$/))) {
    const mon = monthFromName(m[1]);
    return mon ? ym(fullYear(m[2]), mon) : null;
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{2}|\d{4})$/))) return ym(fullYear(m[2]), +m[1]);
  // A full date printed as the bill month: keep its month
  const d = parsePrintedDate(s);
  return d ? d.slice(0, 7) : null;
}

function validIsoDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? validYmd(+m[1], +m[2], +m[3]) : null;
}

function validIsoMonth(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  return y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 ? `${y}-${m[2]}` : null;
}

/** Prefer our day-first parse of the printed text; fall back to the model's ISO if valid. */
export function normalizeDate(v: { printed: string | null; iso: string | null }): string | null {
  return parsePrintedDate(v.printed) ?? validIsoDate(v.iso);
}

export function normalizeMonth(v: { printed: string | null; iso: string | null }): string | null {
  return parsePrintedMonth(v.printed) ?? validIsoMonth(v.iso);
}

/** File-name hint: KESC_0002.png -> KE, LESCO_0001.jpg -> LESCO */
export function providerFromFileName(fileName: string | null | undefined): Provider | null {
  if (!fileName) return null;
  const base = fileName.split(/[\\/]/).pop()!.toUpperCase();
  if (/^(KESC|KE|KELECTRIC|K-ELECTRIC)[_\-\s]/.test(base)) return "KE";
  if (/^LESCO[_\-\s]/.test(base)) return "LESCO";
  if (/^IESCO[_\-\s]/.test(base)) return "IESCO";
  return null;
}

export interface NormalizedBill {
  level1: Level1;
  labels: { charges: string[]; taxes: string[] };
  taxesCombined: boolean;
  multiplyingFactor: number | null;
  history: HistoryRow[];
  droppedLines: string[];
}

export function normalizeExtraction(raw: RawExtraction, fileName?: string): NormalizedBill {
  const l = emptyLevel1();
  const droppedLines: string[] = [];

  l.provider = raw.provider ?? providerFromFileName(fileName);
  l.tariff = normalizeTariff(raw.tariff);
  l.sanctioned_load_kw = parseLoadKw(raw.sanctioned_load);
  l.bill_month = normalizeMonth(raw.bill_month);
  l.reading_date = normalizeDate(raw.reading_date);
  l.issue_date = normalizeDate(raw.issue_date);
  l.due_date = normalizeDate(raw.due_date);
  l.previous_reading = parseNumber(raw.previous_reading);
  l.current_reading = parseNumber(raw.current_reading);
  l.units_consumed = parseNumber(raw.units_consumed);

  const chargeLabels: string[] = [];
  for (const c of raw.charges) {
    let amount = parseAmount(c.amount);
    if (amount === null) {
      droppedLines.push(`charge "${c.label}" (unparseable amount "${c.amount}")`);
      continue;
    }
    if (amount === 0) continue;
    if (c.type === "subsidy" && amount > 0) amount = -amount;
    l.charges.push({ type: c.type, amount });
    chargeLabels.push(c.label.trim().replace(/\s+/g, " "));
  }

  const taxLabels: string[] = [];
  if (!raw.taxes_only_combined) {
    for (const t of raw.taxes) {
      const amount = parseAmount(t.amount);
      if (amount === null) {
        droppedLines.push(`tax "${t.label}" (unparseable amount "${t.amount}")`);
        continue;
      }
      if (amount === 0) continue;
      l.taxes.push({ type: t.type, amount });
      taxLabels.push(t.label.trim().replace(/\s+/g, " "));
    }
  }

  l.total_charges = parseAmount(raw.total_charges);
  // A subtotal row printed twice ("Total" and "Net Electricity Charges") is not two charges: keep one.
  if (l.total_charges !== null) {
    const same = l.charges.map((c, i) => (c.amount === l.total_charges ? i : -1)).filter((i) => i >= 0);
    if (same.length >= 2) {
      for (const i of same.slice(1).reverse()) {
        droppedLines.push(`charge "${chargeLabels[i]}" (repeats the printed charges subtotal)`);
        l.charges.splice(i, 1);
        chargeLabels.splice(i, 1);
      }
    }
  }
  l.total_taxes = parseAmount(raw.total_taxes);
  l.current_bill = parseAmount(raw.current_bill);
  l.arrears = parseAmount(raw.arrears);
  l.payable_within_due_date = parseAmount(raw.payable_within_due_date);

  const late = raw.payable_after_due_date.map(parseAmount).filter((n): n is number => n !== null);
  l.payable_after_due_date = late.length ? Math.max(...late) : null;

  let history: HistoryRow[] = raw.history.map((h) => ({
    month: normalizeMonth(h.month),
    monthLabel: h.month.printed.trim(),
    units: parseNumber(h.units),
    amount: parseAmount(h.amount),
    payment: parseAmount(h.payment),
  }));
  history = inferHistoryYears(history);
  // Oldest first when every month parsed; otherwise keep the printed order.
  if (history.length > 1 && history.every((h) => h.month)) {
    history = [...history].sort((a, b) => a.month!.localeCompare(b.month!));
  }
  history = history.filter((h) => h.units !== null || h.amount !== null || h.payment != null);

  return {
    level1: orderLevel1(l),
    labels: { charges: chargeLabels, taxes: taxLabels },
    taxesCombined: raw.taxes_only_combined,
    multiplyingFactor: parseNumber(raw.multiplying_factor),
    history,
    droppedLines,
  };
}

const shiftMonth = (ym: string, by: number): string => {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + by;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};

/**
 * History labels like "Apr" (bar charts print the year once above the chart) parse to no month.
 * Rows are consecutive months in printed order, so a year-less row takes its year from a dated
 * neighbour, but only if its printed month name matches the expected month. Otherwise it stays null.
 */
export function inferHistoryYears(rows: HistoryRow[]): HistoryRow[] {
  const out = rows.map((r) => ({ ...r }));
  const monthOnly = (label: string) => {
    const m = label.trim().match(/^([A-Za-z]{3,9})\b/);
    return m ? monthFromName(m[1]) : null;
  };
  for (let pass = 0; pass < out.length; pass++) {
    let changed = false;
    for (let i = 0; i < out.length; i++) {
      if (out[i].month) continue;
      const mo = monthOnly(out[i].monthLabel);
      if (!mo) continue;
      const next = out[i + 1]?.month;
      const prev = out[i - 1]?.month;
      const cand = next ? shiftMonth(next, -1) : prev ? shiftMonth(prev, 1) : null;
      if (cand && Number(cand.slice(5, 7)) === mo) {
        out[i].month = cand;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return out;
}

/** Field-level "is this mostly unreadable" ratio used for the `unreadable` error. */
export function nullRatio(l: Level1): number {
  const keys: (keyof Level1)[] = [
    "tariff",
    "bill_month",
    "due_date",
    "units_consumed",
    "current_bill",
    "payable_within_due_date",
    "previous_reading",
    "current_reading",
    "issue_date",
    "reading_date",
  ];
  const nulls = keys.filter((k) => l[k] === null).length;
  return nulls / keys.length;
}

export type { BillFacts };
