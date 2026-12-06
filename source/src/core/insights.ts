/**
 * Deterministic reading of a bill (no AI): how the amounts relate, and what is worth a customer's attention
 * that the headline numbers don't already say. Used by the page and by the chat context, so both agree.
 */
import type { BillFacts } from "./schema";
import { withinTolerance } from "./validate";

const r2 = (n: number) => Math.round(n * 100) / 100;
const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const n2 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const pkr = (n: number) => `PKR ${n2(n)}`;
const sum = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));

export interface Insight {
  id: "arrears" | "taxes" | "rate" | "fpa" | "unpaid";
  /** owe = money you owe or lose; plain = good to know */
  tone: "owe" | "plain";
  title: string;
  text: string;
}

export function fpaOf(f: BillFacts): number {
  return sum(f.level1.charges.filter((c) => c.type === "fpa").map((c) => c.amount));
}

/** Short, unmistakable lines saying which printed number is what. Stops "current bill" being mistaken for "taxes". */
export function structureLines(f: BillFacts): string[] {
  const l = f.level1;
  const out: string[] = [];
  if (l.current_bill !== null) out.push(`Current bill = PKR ${n2(l.current_bill)}: this month's electricity charges plus taxes. It is NOT the taxes and NOT the amount to pay.`);
  else out.push("Current bill is not printed on this bill (do not substitute another figure for it).");
  if (l.total_charges !== null) out.push(`Electricity charges subtotal = PKR ${n2(l.total_charges)}.`);
  if (l.total_taxes !== null) out.push(`Taxes (only the tax lines) = PKR ${n2(l.total_taxes)}.`);
  else out.push("No tax total is printed.");
  const fpa = fpaOf(f);
  if (fpa !== 0 && l.total_charges !== null && !withinTolerance(sum(l.charges.map((c) => c.amount)), l.total_charges)) out.push(`FPA of PKR ${n2(fpa)} is billed after the charges subtotal.`);
  if (l.arrears !== null) out.push(`Arrears = PKR ${n2(l.arrears)} (${l.arrears > 0 ? "unpaid from earlier bills" : l.arrears < 0 ? "credit from earlier bills" : "none"}).`);
  if (l.payable_within_due_date !== null) out.push(`Payable within due date = PKR ${n2(l.payable_within_due_date)}: current bill + arrears (+ FPA if billed separately).`);
  if (l.total_taxes !== null && l.current_bill !== null && l.current_bill > 0 && l.total_taxes >= l.current_bill * 0.9) {
    out.push(`WARNING: the taxes figure (${n2(l.total_taxes)}) is almost the whole current bill (${n2(l.current_bill)}). The extraction may have mixed them up. Say the figures look unusual; do not present either as certain.`);
  }
  return out;
}

/** Up to three things worth knowing, most important first. */
export function insights(f: BillFacts): Insight[] {
  const l = f.level1;
  const out: Insight[] = [];
  const pay = l.payable_within_due_date;

  if (l.arrears !== null && l.arrears >= 1 && pay !== null && pay > 0 && l.arrears / pay >= 0.2) {
    out.push({ id: "arrears", tone: "owe", title: "Old unpaid dues", text: `${Math.round((l.arrears / pay) * 100)}% of what you pay now (${pkr(l.arrears)}) is left over from earlier bills, not this month's electricity.` });
  }

  if (l.total_taxes !== null && l.current_bill !== null && l.current_bill > 0) {
    const share = (l.total_taxes / l.current_bill) * 100;
    if (share >= 20 && share < 90) out.push({ id: "taxes", tone: "plain", title: "Taxes", text: `Taxes are ${Math.round(share)}% of this month's bill (${pkr(l.total_taxes)} of ${pkr(l.current_bill)}). They are added on top of the electricity itself.` });
  }

  const units = l.units_consumed;
  if (l.current_bill !== null && units && units > 0) {
    const rate = l.current_bill / units;
    const past = f.history.filter((h) => h.units && h.units > 0 && h.amount !== null && h.amount > 0 && h.month !== l.bill_month);
    if (past.length >= 3) {
      const avg = sum(past.map((h) => h.amount!)) / sum(past.map((h) => h.units!));
      const diff = ((rate - avg) / avg) * 100;
      if (Math.abs(diff) >= 10) {
        out.push({
          id: "rate",
          tone: diff > 0 ? "owe" : "plain",
          title: "Price per unit",
          text: `Each unit cost you about ${pkr(r2(rate))} this month${diff > 0 ? `, ${Math.round(diff)}% more than your usual ${pkr(r2(avg))}` : `, ${Math.round(-diff)}% less than your usual ${pkr(r2(avg))}`}. This is the whole bill divided by units, taxes and fees included.`,
        });
      }
    }
  }

  const fpa = fpaOf(f);
  if (fpa > 0 && l.current_bill !== null && l.current_bill > 0 && (fpa / l.current_bill) * 100 >= 5) {
    out.push({ id: "fpa", tone: "plain", title: "Fuel price adjustment", text: `${pkr(fpa)} (${Math.round((fpa / l.current_bill) * 100)}% of this month's bill) is a fuel price adjustment (FPA). It depends on fuel costs, not on how much you used.` });
  }

  const unpaid = f.history.filter((h) => h.payment != null && h.payment <= 0 && h.amount !== null && h.amount > 0 && h.month !== l.bill_month);
  if (unpaid.length >= 1) {
    out.push({ id: "unpaid", tone: "owe", title: "Months with no payment", text: `The history table shows no payment for ${unpaid.length} ${unpaid.length === 1 ? "month" : "months"}${unpaid.length <= 3 ? ` (${unpaid.map((h) => h.monthLabel || h.month).join(", ")})` : ""}.` });
  }
  return out.slice(0, 3);
}

export function insightLines(f: BillFacts): string[] {
  return insights(f).map((i) => `- ${i.title}: ${i.text}`);
}
