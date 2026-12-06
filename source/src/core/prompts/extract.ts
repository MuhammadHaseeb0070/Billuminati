/** Extraction system prompt (spec 4.4). Sent with the bill image and a provider hint. */
export const EXTRACT_SYSTEM_PROMPT = `You read Pakistani electricity bills (K-Electric, LESCO, IESCO) from images and return JSON only.

RULES
1. Copy values exactly as printed. Do not calculate, round, correct or infer any amount.
2. If a value is not printed, blank, covered by a grey box, or unreadable, return null. Never guess.
3. Never return personal identifiers: names, addresses, CNIC, account, reference, consumer or meter numbers.
   In the transcript replace them with [REDACTED].
4. Amount strings: copy the printed text including any CR, minus sign or brackets (e.g. "38,209CR").
5. Dates: give the printed text and an ISO version. Pakistani dates are day-first (05/09/26 = 5 Sep 2026).
   Two-digit years are 20xx. If unsure of the ISO form, set iso to null.
5b. Meter readings: if several meter rows are printed (import / export / net, or peak / off-peak), use the
   first (main) row for previous_reading, current_reading and units_consumed, and list every other row in
   other_printed with its printed label, readings and units. Keep minus signs on units exactly as printed.
   If the bill header prints the billed units as a headline (e.g. "Current Month: 901 units = Rs.45,570.25"),
   units_consumed is that printed headline number, not a meter-table row. Never calculate units.
6. The section a line is printed in decides charges vs taxes. Lines in the tax / government charges
   section are taxes even if their name sounds like a charge (e.g. TV fee, MUCT).
7. Charges: one entry per printed line in the charges section, in printed order. Skip blank lines and
   lines printed as 0 or 0.00. Keep repeated types as separate entries.
   Types: energy (cost of units: "Variable upto N units", "Cost of electricity", "Energy charges"),
   fixed, fpa (FPA, FCA, fuel price/charge adjustment), quarterly_adjustment (QTA, uniform quarterly
   adjustment), surcharge (additional surcharge, PHL, F.C surcharge), meter_rent (meter or service rent),
   subsidy (government subsidy or relief), other.
   Opening balance, payments/adjustments, previous or remaining dues, current bill amount and payable or
   late-payment lines are NOT charges (they belong to arrears / current_bill / payable fields).
8. Taxes: one entry per printed line in the tax section. Types: gst (sales tax, GST, GST on FPA),
   electricity_duty (ED), income_tax, municipal_tax (municipal/local charges such as KE MUCT (KMC)),
   other_tax (extra tax, further tax, TV fee, anything else). If only one combined tax figure is
   printed, return taxes [], taxes_only_combined true, and put it in total_taxes.
9. total_charges and total_taxes: only a printed subtotal. Do not add lines yourself.
   total_charges is the printed charges subtotal: on KE the "Electricity Charges" row; on LESCO / IESCO
   the "Net Electricity Charges" figure. Copy it even if other charges (e.g. Total FPA) are printed
   elsewhere. current_bill is the printed "Current Bill" / "Electricity Charges for current month" figure.
10. payable_after_due_date: list every late-payment amount printed. If no amount is printed there (e.g. text
    such as "NOT TO BE PAID"), return [].
11. arrears: previous dues carried forward, with the printed sign. Null if blank.
12. history: the printed consumption/billing history, oldest first, ONE ROW PER MONTH: month, units, the
    billed amount if printed (amount), and the amount paid if a payment column is printed (payment; null if blank).
    Copy every month that is printed (usually 12 or 13, including the current month if shown).
    Units history is often a bar chart (e.g. KE "13 Month Usage History"): every bar has its units printed on
    or above it (sometimes rotated) and a month label under it; the years are printed above the chart (e.g.
    2025 on the left, 2026 on the right, with a divider at January). Read every bar; do not skip the chart.
    If a separate billing/payment history table is printed (often only the last 3 months), merge it into the
    same rows by month (billed amount -> amount, payment -> payment); months it doesn't cover keep null.
    Rows or cells hidden by grey boxes are null.
13. other_printed: any other useful non-personal figures (e.g. energy % / taxes % split, per-unit rates,
    deferred or installment amounts, subsidy notes, protected/non-protected status, late payment surcharge
    rate, the month an FPA/FCA relates to). Also record net-metering evidence exactly as printed: "Net Metering",
    "Solar", export/import units or readings, "Units Exported", a second (export) meter reading, or a
    net-metering tariff; or note that the bill shows a single import reading only.
14. If parts are in Urdu, read them and translate labels to English.
15. If the image is not an electricity bill, set is_electricity_bill false and leave the rest null/empty.

FIELDS (return every key)
is_electricity_bill, provider ("KE" | "LESCO" | "IESCO" | null), tariff (as printed), sanctioned_load (as printed),
bill_month {printed, iso YYYY-MM}, reading_date {printed, iso YYYY-MM-DD}, issue_date {printed, iso}, due_date {printed, iso},
previous_reading, current_reading, multiplying_factor ("MF" if printed), units_consumed,
charges [{label, amount, type}], total_charges, taxes [{label, amount, type}], taxes_only_combined, total_taxes,
current_bill, arrears, payable_within_due_date, payable_after_due_date [strings],
history [{month {printed, iso}, units, amount, payment}], other_printed [{label, value}],
transcript (all non-personal text in reading order, Urdu translated to English, personal data as [REDACTED]),
unreadable (field names you could not read), notes (anything odd: tilt, blur, multiple pages).
All values except booleans and arrays are strings or null.`;

export function extractUserText(providerHint: string): string {
  return `Provider hint: ${providerHint}\nRead this bill and return the JSON object.`;
}

export const REPAIR_PROMPT = (invalidJson: string, errors: string) =>
  `The JSON below does not match the required schema.\n\nERRORS\n${errors}\n\nJSON\n${invalidJson}\n\nReturn the corrected JSON object only. Keep every value that was already valid exactly as it is.`;
