/** Builds the BILL CONTEXT block sent with every answer (spec 5.1). Deterministic, cached per bill. */
import { insightLines, structureLines } from "./insights";
import { CHARGE_TYPE_LABEL, TAX_TYPE_LABEL, monthName } from "./metrics";
import type { BillFacts, Level1 } from "./schema";

const FIELD_LABEL: Record<keyof Level1, string> = {
  provider: "Provider",
  tariff: "Tariff",
  sanctioned_load_kw: "Sanctioned load (kW)",
  bill_month: "Bill month",
  reading_date: "Reading date",
  issue_date: "Issue date",
  due_date: "Due date",
  previous_reading: "Previous reading",
  current_reading: "Current reading",
  units_consumed: "Units consumed",
  charges: "Charges",
  total_charges: "Total charges",
  taxes: "Taxes",
  total_taxes: "Total taxes",
  current_bill: "Current bill",
  arrears: "Arrears",
  payable_within_due_date: "Payable within due date",
  payable_after_due_date: "Payable after due date",
};
export { FIELD_LABEL };

export function nullReason(f: BillFacts, key: keyof Level1): string {
  const unreadable = f.unreadable.map((u) => u.toLowerCase());
  if (unreadable.some((u) => u.includes(String(key)) || String(key).includes(u))) return "couldn't be read on the image";
  if (key === "taxes" && f.taxesCombined) return "only a combined tax figure is printed";
  if (key === "arrears") return "blank on the bill (no earlier dues)";
  return "not printed on this bill, or covered";
}

export function buildBillContext(f: BillFacts, tag?: string): string {
  const l = f.level1;
  const lines: string[] = [];
  if (tag) lines.push(`=== ${tag} ===`);
  lines.push("LEVEL 1 JSON (values as printed; amounts in PKR; negative = credit):");
  lines.push(JSON.stringify(l));

  lines.push("\nHOW THE AMOUNTS RELATE (computed by code; use these to tell the figures apart):");
  structureLines(f).forEach((s) => lines.push(`- ${s}`));
  const notable = insightLines(f);
  if (notable.length) {
    lines.push("\nNOTABLE FACTS (computed by code; mention the relevant one when it helps the customer):");
    notable.forEach((s) => lines.push(s));
  }

  lines.push("\nCHARGE LINES (printed label → type = amount):");
  if (l.charges.length) l.charges.forEach((c, i) => lines.push(`${i + 1}. ${f.labels.charges[i] ?? CHARGE_TYPE_LABEL[c.type]} → ${c.type} = ${c.amount}`));
  else lines.push("(none printed)");

  lines.push("\nTAX LINES (printed label → type = amount):");
  if (f.taxesCombined) lines.push(`(only one combined tax figure is printed: total_taxes = ${l.total_taxes ?? "null"})`);
  else if (l.taxes.length) l.taxes.forEach((t, i) => lines.push(`${i + 1}. ${f.labels.taxes[i] ?? TAX_TYPE_LABEL[t.type]} → ${t.type} = ${t.amount}`));
  else lines.push("(none printed)");

  lines.push("\nCONSUMPTION HISTORY (printed table, oldest first):");
  if (f.history.length)
    f.history.forEach((h) =>
      lines.push(`${h.month ? monthName(h.month) : h.monthLabel} (${h.month ?? "month unclear"}): units ${h.units ?? "not shown"}, billed amount ${h.amount ?? "not shown"}, payment ${h.payment ?? "not shown"}`),
    );
  else lines.push("(no history table printed or readable)");

  if (f.multiplyingFactor !== null) lines.push(`\nMULTIPLYING FACTOR (MF): ${f.multiplyingFactor}`);

  lines.push("\nOTHER PRINTED FIGURES:");
  if (f.otherPrinted.length) f.otherPrinted.forEach((o) => lines.push(`- ${o.label}: ${o.value}`));
  else lines.push("(none)");

  lines.push("\nNULL FIELDS AND WHY:");
  const nulls = (Object.keys(FIELD_LABEL) as (keyof Level1)[]).filter((k) => l[k] === null);
  if (nulls.length) nulls.forEach((k) => lines.push(`- ${k}: ${nullReason(f, k)}`));
  else lines.push("(none)");

  lines.push("\nCROSS-CHECKS (flags only; values were NOT corrected):");
  f.checks.forEach((c) => lines.push(`- ${c.id} ${c.status.toUpperCase()}: ${c.title}. ${c.detail}`));

  if (f.notes) lines.push(`\nREADER NOTES: ${f.notes}`);
  lines.push("\nTRANSCRIPT (personal data removed):");
  lines.push(f.transcript || "(no transcript)");
  return lines.join("\n");
}
