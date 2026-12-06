/**
 * Precomputed numbers for answers. Every metric carries its formula so the model can cite it
 * and the UI can show "How this was worked out". Pure code, no AI.
 */
import type { BillFacts, ChargeType, Level1, TaxType } from "./schema";

export interface Metric {
  name: string;
  value: number;
  unit: "PKR" | "%" | "units" | "days" | "months" | "PKR/unit" | "count";
  formula: string;
  estimate?: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => r2((a / b) * 100);
const sum = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : r2((s[m - 1] + s[m]) / 2);
}

function dayNum(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export const CHARGE_TYPE_LABEL: Record<ChargeType, string> = {
  energy: "Energy",
  fixed: "Fixed charge",
  fpa: "Fuel price adjustment",
  quarterly_adjustment: "Quarterly adjustment",
  surcharge: "Surcharge",
  meter_rent: "Meter rent",
  subsidy: "Subsidy",
  other: "Other charge",
};
export const TAX_TYPE_LABEL: Record<TaxType, string> = {
  gst: "Sales tax (GST)",
  electricity_duty: "Electricity duty",
  income_tax: "Income tax",
  municipal_tax: "Municipal tax",
  other_tax: "Other tax",
};

export function monthName(ym: string | null, long = false): string {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  const names = long
    ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[m - 1]} ${y}`;
}

export function computeMetrics(f: Pick<BillFacts, "level1" | "labels" | "history" | "multiplyingFactor" | "taxesCombined">): Metric[] {
  const l: Level1 = f.level1;
  const out: Metric[] = [];
  const add = (m: Metric) => {
    if (Number.isFinite(m.value)) out.push({ ...m, value: r2(m.value) });
  };

  const bill = l.current_bill;
  const chargesTotal = l.total_charges ?? (l.charges.length ? sum(l.charges.map((c) => c.amount)) : null);
  const taxesTotal = l.total_taxes ?? (l.taxes.length ? sum(l.taxes.map((t) => t.amount)) : null);
  const chargesSrc = l.total_charges !== null ? "total_charges (printed)" : "sum of charge lines";
  const taxesSrc = l.total_taxes !== null ? "total_taxes (printed)" : "sum of tax lines";

  if (l.charges.length) add({ name: "sum_of_charge_lines", value: sum(l.charges.map((c) => c.amount)), unit: "PKR", formula: "sum of every charge line" });
  if (l.taxes.length) add({ name: "sum_of_tax_lines", value: sum(l.taxes.map((t) => t.amount)), unit: "PKR", formula: "sum of every tax line" });

  if (bill && bill !== 0) {
    if (taxesTotal !== null) add({ name: "taxes_share_of_current_bill", value: pct(taxesTotal, bill), unit: "%", formula: `${taxesSrc} / current_bill × 100` });
    if (chargesTotal !== null) add({ name: "charges_share_of_current_bill", value: pct(chargesTotal, bill), unit: "%", formula: `${chargesSrc} / current_bill × 100` });

    l.charges.forEach((c, i) =>
      add({ name: `charge_line_${i + 1}_share (${f.labels.charges[i] ?? c.type})`, value: pct(c.amount, bill), unit: "%", formula: `charge line ${i + 1} / current_bill × 100` }),
    );
    l.taxes.forEach((t, i) =>
      add({ name: `tax_line_${i + 1}_share (${f.labels.taxes[i] ?? t.type})`, value: pct(t.amount, bill), unit: "%", formula: `tax line ${i + 1} / current_bill × 100` }),
    );
  }

  const lines = [
    ...l.charges.map((c, i) => ({ label: f.labels.charges[i] ?? CHARGE_TYPE_LABEL[c.type], amount: c.amount, kind: "charge" })),
    ...l.taxes.map((t, i) => ({ label: f.labels.taxes[i] ?? TAX_TYPE_LABEL[t.type], amount: t.amount, kind: "tax" })),
  ];
  if (lines.length) {
    const largest = lines.reduce((a, b) => (b.amount > a.amount ? b : a));
    add({ name: `largest_line (${largest.kind}: ${largest.label})`, value: largest.amount, unit: "PKR", formula: "max over all charge and tax lines" });
  }

  // Totals by type (useful when one type appears on several lines, and for Compare)
  const byType = new Map<string, number>();
  l.charges.forEach((c) => byType.set(`charges_type_${c.type}`, (byType.get(`charges_type_${c.type}`) ?? 0) + c.amount));
  l.taxes.forEach((t) => byType.set(`taxes_type_${t.type}`, (byType.get(`taxes_type_${t.type}`) ?? 0) + t.amount));
  for (const [k, v] of byType) {
    const n = (k.startsWith("charges") ? l.charges.filter((c) => `charges_type_${c.type}` === k) : l.taxes.filter((t) => `taxes_type_${t.type}` === k)).length;
    if (n > 1) add({ name: `${k}_total`, value: v, unit: "PKR", formula: `sum of the ${n} lines of this type` });
  }

  // Readings
  if (l.current_reading !== null && l.previous_reading !== null) {
    const mf = f.multiplyingFactor && f.multiplyingFactor > 0 ? f.multiplyingFactor : 1;
    const u = (l.current_reading - l.previous_reading) * mf;
    add({ name: "units_from_readings", value: u, unit: "units", formula: `(current_reading − previous_reading)${mf !== 1 ? ` × MF ${mf}` : ""}` });
    if (l.units_consumed !== null)
      add({ name: "units_printed_minus_units_from_readings", value: l.units_consumed - u, unit: "units", formula: "units_consumed − units_from_readings" });
  }

  // Late payment
  if (l.payable_after_due_date !== null && l.payable_within_due_date !== null) {
    const pen = l.payable_after_due_date - l.payable_within_due_date;
    add({ name: "late_payment_extra", value: pen, unit: "PKR", formula: "payable_after_due_date − payable_within_due_date" });
    if (l.payable_within_due_date !== 0)
      add({ name: "late_payment_extra_pct", value: pct(pen, l.payable_within_due_date), unit: "%", formula: "late_payment_extra / payable_within_due_date × 100" });
  }

  // Dates
  const d = (a: string | null, b: string | null, name: string, formula: string) => {
    if (a && b) add({ name, value: dayNum(b) - dayNum(a), unit: "days", formula });
  };
  d(l.reading_date, l.issue_date, "days_reading_to_issue", "issue_date − reading_date");
  d(l.issue_date, l.due_date, "days_issue_to_due", "due_date − issue_date");
  d(l.reading_date, l.due_date, "days_reading_to_due", "due_date − reading_date");

  // Arrears
  if (l.arrears !== null && l.payable_within_due_date) {
    add({ name: "arrears_share_of_payable", value: pct(l.arrears, l.payable_within_due_date), unit: "%", formula: "arrears / payable_within_due_date × 100" });
  }

  // Cost per unit
  if (bill !== null && l.units_consumed) {
    add({ name: "effective_cost_per_unit", value: bill / l.units_consumed, unit: "PKR/unit", formula: "current_bill / units_consumed (estimate: includes taxes and fixed charges)", estimate: true });
    const energy = l.charges.filter((c) => c.type === "energy");
    if (energy.length)
      add({ name: "energy_charge_per_unit", value: sum(energy.map((c) => c.amount)) / l.units_consumed, unit: "PKR/unit", formula: "sum of energy charge lines / units_consumed" });
    if (chargesTotal !== null)
      add({ name: "charges_per_unit", value: chargesTotal / l.units_consumed, unit: "PKR/unit", formula: `${chargesSrc} / units_consumed`, estimate: true });
  }

  // History
  const hu = f.history.filter((h) => h.units !== null) as (typeof f.history[number] & { units: number })[];
  if (hu.length) {
    const units = hu.map((h) => h.units);
    const avg = sum(units) / units.length;
    const lbl = (h: { month: string | null; monthLabel: string }) => (h.month ? monthName(h.month) : h.monthLabel);
    const minH = hu.reduce((a, b) => (b.units < a.units ? b : a));
    const maxH = hu.reduce((a, b) => (b.units > a.units ? b : a));
    add({ name: "history_months_count", value: hu.length, unit: "months", formula: "rows in the printed history table with units" });
    add({ name: "history_total_units", value: sum(units), unit: "units", formula: "sum of history units" });
    add({ name: "history_average_units", value: avg, unit: "units", formula: `sum of history units / ${hu.length}` });
    add({ name: "history_median_units", value: median(units), unit: "units", formula: "median of history units" });
    add({ name: `history_min_units (${lbl(minH)})`, value: minH.units, unit: "units", formula: "lowest month in history" });
    add({ name: `history_max_units (${lbl(maxH)})`, value: maxH.units, unit: "units", formula: "highest month in history" });
    for (const t of [100, 200, 300]) {
      add({ name: `history_months_above_${t}_units`, value: units.filter((u) => u > t).length, unit: "months", formula: `count of history months with units > ${t}` });
    }

    const ha = f.history.filter((h) => h.amount !== null).map((h) => h.amount!) ;
    if (ha.length) {
      add({ name: "history_total_amount", value: sum(ha), unit: "PKR", formula: "sum of history amounts" });
      add({ name: "history_average_amount", value: sum(ha) / ha.length, unit: "PKR", formula: `sum of history amounts / ${ha.length}` });
    }

    if (l.units_consumed !== null) {
      const cur = l.units_consumed;
      add({ name: "current_units_minus_history_average", value: cur - avg, unit: "units", formula: "units_consumed − history_average_units" });
      if (avg) add({ name: "current_units_vs_history_average_pct", value: pct(cur - avg, avg), unit: "%", formula: "(units_consumed − history_average_units) / history_average_units × 100" });

      // Is the current month part of the printed history?
      const inHist = l.bill_month ? hu.some((h) => h.month === l.bill_month) : false;
      const others = l.bill_month ? hu.filter((h) => h.month !== l.bill_month) : hu;
      if (inHist && others.length) {
        const avgEx = sum(others.map((h) => h.units)) / others.length;
        add({ name: "history_average_units_excluding_current_month", value: avgEx, unit: "units", formula: `sum of the other ${others.length} months / ${others.length}` });
        add({ name: "current_units_vs_average_excluding_current_pct", value: pct(cur - avgEx, avgEx || 1), unit: "%", formula: "(units_consumed − average excluding current) / average excluding current × 100" });
      }

      if (l.bill_month) {
        const [y, m] = l.bill_month.split("-").map(Number);
        const lastYear = `${y - 1}-${String(m).padStart(2, "0")}`;
        const ly = hu.find((h) => h.month === lastYear);
        if (ly) {
          add({ name: `same_month_last_year_units (${monthName(lastYear)})`, value: ly.units, unit: "units", formula: "history row for the same month last year" });
          add({ name: "current_minus_same_month_last_year_units", value: cur - ly.units, unit: "units", formula: "units_consumed − same month last year" });
          if (ly.units) add({ name: "current_vs_same_month_last_year_pct", value: pct(cur - ly.units, ly.units), unit: "%", formula: "(units_consumed − last year) / last year × 100" });
        }
        const prevM = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
        const pm = hu.find((h) => h.month === prevM);
        if (pm) {
          add({ name: `previous_month_units (${monthName(prevM)})`, value: pm.units, unit: "units", formula: "history row for the previous month" });
          add({ name: "month_on_month_change_units", value: cur - pm.units, unit: "units", formula: "units_consumed − previous month" });
          if (pm.units) add({ name: "month_on_month_change_pct", value: pct(cur - pm.units, pm.units), unit: "%", formula: "(units_consumed − previous month) / previous month × 100" });
        }
      }
    }
  }

  /* ----- Series metrics for the common questions (trend, seasons, forecast, payments) ----- */
  const series = f.history.filter((h) => h.month && h.units !== null).map((h) => ({ month: h.month!, units: h.units! }));
  if (l.bill_month && l.units_consumed !== null && !series.some((s) => s.month === l.bill_month)) series.push({ month: l.bill_month, units: l.units_consumed });
  series.sort((a, b) => a.month.localeCompare(b.month));
  const mName = (ym: string) => monthName(ym);

  if (series.length >= 3) {
    const last3 = series.slice(-3);
    const desc = last3.map((s) => `${mName(s.month)} ${s.units}`).join(", ");
    add({ name: `last_3_months_units (${desc})`, value: last3[2].units - last3[0].units, unit: "units", formula: "latest of the last 3 months − earliest of the last 3 months (positive = up)" });
    add({ name: "last_3_months_average_units", value: sum(last3.map((s) => s.units)) / 3, unit: "units", formula: `(${last3.map((s) => s.units).join(" + ")}) / 3` });
  }

  const season = (months: number[]) => series.filter((s) => months.includes(Number(s.month.slice(5, 7))));
  const summer = season([6, 7, 8]);
  const winter = season([12, 1, 2]);
  if (summer.length) add({ name: `summer_average_units Jun–Aug (${summer.map((s) => `${mName(s.month)} ${s.units}`).join(", ")})`, value: sum(summer.map((s) => s.units)) / summer.length, unit: "units", formula: `sum of ${summer.length} summer months / ${summer.length}` });
  if (winter.length) add({ name: `winter_average_units Dec–Feb (${winter.map((s) => `${mName(s.month)} ${s.units}`).join(", ")})`, value: sum(winter.map((s) => s.units)) / winter.length, unit: "units", formula: `sum of ${winter.length} winter months / ${winter.length}` });
  if (summer.length && winter.length) {
    const sa = sum(summer.map((s) => s.units)) / summer.length;
    const wa = sum(winter.map((s) => s.units)) / winter.length;
    add({ name: "summer_minus_winter_average_units", value: sa - wa, unit: "units", formula: "summer_average_units − winter_average_units" });
    add({ name: "summer_total_minus_winter_total_units", value: sum(summer.map((s) => s.units)) - sum(winter.map((s) => s.units)), unit: "units", formula: `sum of ${summer.length} summer months − sum of ${winter.length} winter months` });
  }

  if (l.bill_month) {
    const [y, m] = l.bill_month.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    const nextLastYear = `${Number(next.slice(0, 4)) - 1}-${next.slice(5)}`;
    const nly = series.find((s) => s.month === nextLastYear);
    if (nly) add({ name: `next_month_same_month_last_year_units (${mName(nextLastYear)})`, value: nly.units, unit: "units", formula: `history units for ${mName(nextLastYear)}, the same month last year as next month (${mName(next)})`, estimate: true });
    // Previous-month units x this bill's effective rate
    const prevM = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const pm = series.find((s) => s.month === prevM);
    if (pm && bill !== null && l.units_consumed) {
      add({ name: `estimated_bill_at_previous_month_units (${mName(prevM)} ${pm.units} units)`, value: (bill / l.units_consumed) * pm.units, unit: "PKR", formula: "effective_cost_per_unit × previous month units (estimate: tariff slabs and taxes are not linear)", estimate: true });
    }
  }

  const billed = f.history.filter((h) => h.amount !== null && h.amount !== undefined);
  if (billed.length) {
    add({ name: `monthly_set_aside_from_history (${billed.length} months)`, value: sum(billed.map((h) => h.amount!)) / billed.length, unit: "PKR", formula: `sum of billed amounts in history / ${billed.length}`, estimate: true });
  }
  const pays = f.history.filter((h) => h.payment !== undefined && h.payment !== null);
  if (pays.length) {
    const paid = pays.filter((h) => (h.payment ?? 0) > 0);
    const unpaid = f.history.filter((h) => h.month && (h.payment === null || h.payment === 0) && (h.amount !== null || h.units !== null));
    add({ name: "history_months_with_payment", value: paid.length, unit: "months", formula: "history rows whose payment is above 0" });
    add({ name: `history_months_without_payment${unpaid.length ? ` (${unpaid.map((h) => (h.month ? mName(h.month) : h.monthLabel)).join(", ")})` : ""}`, value: unpaid.length, unit: "months", formula: "history rows with a blank or 0 payment" });
    add({ name: "history_total_paid", value: sum(paid.map((h) => h.payment!)), unit: "PKR", formula: "sum of history payments" });
  }

  return out;
}

export function metricsToText(ms: Metric[]): string {
  if (!ms.length) return "(none: too few values on this bill)";
  return ms
    .map((m) => `${m.name} = ${m.value}${m.unit === "%" ? "%" : ` ${m.unit}`} [${m.formula}]${m.estimate ? " (estimate)" : ""}`)
    .join("\n");
}

export function metricValue(ms: Metric[], prefix: string): number | null {
  return ms.find((m) => m.name === prefix || m.name.startsWith(prefix + " "))?.value ?? null;
}
