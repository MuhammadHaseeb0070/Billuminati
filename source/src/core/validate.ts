/**
 * Arithmetic cross-checks. They raise flags; they NEVER change a value.
 * The bill itself may be inconsistent, and as-printed always wins.
 */
import type { Check, CheckId, Level1 } from "./schema";

export function withinTolerance(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005) + 1e-9;
}

const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function day(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

function mk(
  id: CheckId,
  title: string,
  status: Check["status"],
  detail: string,
  fields: (keyof Level1)[],
): Check {
  return { id, title, status, detail, fields };
}

export function runChecks(l: Level1, multiplyingFactor: number | null = null): Check[] {
  const checks: Check[] = [];
  const mf = multiplyingFactor && multiplyingFactor > 0 ? multiplyingFactor : 1;
  const fpa = sum(l.charges.filter((c) => c.type === "fpa").map((c) => c.amount));
  const lineSum = sum(l.charges.map((c) => c.amount));
  const fpaOutside = fpa !== 0 && l.total_charges !== null && !withinTolerance(lineSum, l.total_charges) && withinTolerance(sum([lineSum, -fpa]), l.total_charges);

  // C1 units = (current - previous) x MF
  {
    const f: (keyof Level1)[] = ["units_consumed", "current_reading", "previous_reading"];
    const title = "Units match the meter readings";
    if (l.units_consumed === null || l.current_reading === null || l.previous_reading === null) {
      checks.push(mk("C1", title, "skipped", "A reading or the units figure isn't on the bill.", f));
    } else {
      const expected = Math.round((l.current_reading - l.previous_reading) * mf * 100) / 100;
      const ok = Math.abs(expected - l.units_consumed) <= 1;
      const mfText = mf !== 1 ? ` × MF ${fmt(mf)}` : "";
      checks.push(
        mk(
          "C1",
          title,
          ok ? "pass" : "fail",
          ok
            ? `${fmt(l.current_reading)} − ${fmt(l.previous_reading)}${mfText} = ${fmt(expected)} units, as printed.`
            : `${fmt(l.current_reading)} − ${fmt(l.previous_reading)}${mfText} = ${fmt(expected)}, but the bill shows ${fmt(l.units_consumed)} units.`,
          f,
        ),
      );
    }
  }

  // C2 sum of charges = total charges
  {
    const f: (keyof Level1)[] = ["charges", "total_charges"];
    const title = "Charge lines add up to the charges total";
    if (l.total_charges === null || l.charges.length === 0) {
      checks.push(mk("C2", title, "skipped", "No printed charges subtotal to compare with.", f));
    } else {
      const s = sum(l.charges.map((c) => c.amount));
      const ok = withinTolerance(s, l.total_charges);
      // LESCO/IESCO print FPA after the "Net Electricity Charges" subtotal, so the subtotal excludes it.
      const outside = !ok && fpa !== 0 && withinTolerance(sum([s, -fpa]), l.total_charges);
      checks.push(
        mk("C2", title, ok || outside ? "pass" : "fail",
          ok
            ? `Lines add up to PKR ${fmt(s)}.`
            : outside
              ? `Lines without FPA add up to PKR ${fmt(sum([s, -fpa]))}, as printed. This bill adds the FPA (PKR ${fmt(fpa)}) after the subtotal.`
              : `Lines add up to PKR ${fmt(s)}, but the subtotal shows PKR ${fmt(l.total_charges)}.`, f),
      );
    }
  }

  // C3 sum of taxes = total taxes
  {
    const f: (keyof Level1)[] = ["taxes", "total_taxes"];
    const title = "Tax lines add up to the taxes total";
    if (l.total_taxes === null || l.taxes.length === 0) {
      checks.push(mk("C3", title, "skipped", "No separate tax lines or no printed tax subtotal.", f));
    } else {
      const s = sum(l.taxes.map((t) => t.amount));
      const ok = withinTolerance(s, l.total_taxes);
      checks.push(
        mk("C3", title, ok ? "pass" : "fail",
          ok ? `Taxes add up to PKR ${fmt(s)}.` : `Taxes add up to PKR ${fmt(s)}, but the subtotal shows PKR ${fmt(l.total_taxes)}.`, f),
      );
    }
  }

  // C4 charges + taxes = current bill
  {
    const f: (keyof Level1)[] = ["total_charges", "total_taxes", "current_bill"];
    const title = "Charges plus taxes equal this month's bill";
    if (l.total_charges === null || l.total_taxes === null || l.current_bill === null) {
      checks.push(mk("C4", title, "skipped", "A subtotal or the current bill isn't printed.", f));
    } else {
      const s = sum([l.total_charges, l.total_taxes]);
      const ok = withinTolerance(s, l.current_bill);
      checks.push(
        mk("C4", title, ok ? "pass" : "fail",
          ok ? `PKR ${fmt(l.total_charges)} + PKR ${fmt(l.total_taxes)} = PKR ${fmt(s)}.` : `Charges + taxes = PKR ${fmt(s)}, but the current bill shows PKR ${fmt(l.current_bill)}.`, f),
      );
    }
  }

  // C5 current bill + arrears = payable within due date
  {
    const f: (keyof Level1)[] = ["current_bill", "arrears", "payable_within_due_date"];
    const title = "Bill plus arrears equals the amount payable";
    if (l.current_bill === null || l.payable_within_due_date === null) {
      checks.push(mk("C5", title, "skipped", "The current bill or the payable amount isn't printed.", f));
    } else {
      const s = sum([l.current_bill, l.arrears ?? 0]);
      const ok = withinTolerance(s, l.payable_within_due_date);
      const arr = l.arrears ? ` + arrears PKR ${fmt(l.arrears)}` : "";
      // FPA billed after the subtotal is also outside the current bill on LESCO/IESCO.
      const withFpa = sum([s, fpa]);
      const fpaOk = !ok && fpaOutside && withinTolerance(withFpa, l.payable_within_due_date);
      // A credit larger than the bill is printed as "nothing to pay".
      const creditOk = !ok && s < 0 && Math.abs(l.payable_within_due_date) < 1;
      checks.push(
        mk("C5", title, ok || fpaOk || creditOk ? "pass" : "fail",
          ok
            ? `PKR ${fmt(l.current_bill)}${arr} = PKR ${fmt(s)}.`
            : fpaOk
              ? `PKR ${fmt(l.current_bill)}${arr} + FPA PKR ${fmt(fpa)} = PKR ${fmt(withFpa)}.`
              : creditOk
                ? `The credit from earlier bills (PKR ${fmt(Math.abs(l.arrears ?? 0))}) is larger than this bill, so nothing is payable.`
                : `Bill${arr ? " + arrears" : ""} = PKR ${fmt(s)}, but the payable shows PKR ${fmt(l.payable_within_due_date)}.`, f),
      );
    }
  }

  // C6 late amount >= on-time amount
  {
    const f: (keyof Level1)[] = ["payable_after_due_date", "payable_within_due_date"];
    const title = "Late amount is not less than the on-time amount";
    if (l.payable_after_due_date === null || l.payable_within_due_date === null) {
      checks.push(mk("C6", title, "skipped", "One of the payable amounts isn't printed.", f));
    } else {
      const ok = l.payable_after_due_date >= l.payable_within_due_date - 1e-9;
      checks.push(
        mk("C6", title, ok ? "pass" : "fail",
          ok ? `PKR ${fmt(l.payable_after_due_date)} after vs PKR ${fmt(l.payable_within_due_date)} on time.` : `The late amount (PKR ${fmt(l.payable_after_due_date)}) is lower than the on-time amount.`, f),
      );
    }
  }

  // C7 reading <= issue <= due
  {
    const f: (keyof Level1)[] = ["reading_date", "issue_date", "due_date"];
    const title = "Dates are in order: reading, issue, due";
    const seq = [
      ["reading", l.reading_date],
      ["issue", l.issue_date],
      ["due", l.due_date],
    ].filter((x): x is [string, string] => x[1] !== null);
    if (seq.length < 2) {
      checks.push(mk("C7", title, "skipped", "Fewer than two of the dates are printed.", f));
    } else {
      let ok = true;
      for (let i = 1; i < seq.length; i++) if (day(seq[i][1]) < day(seq[i - 1][1])) ok = false;
      checks.push(
        mk("C7", title, ok ? "pass" : "fail",
          ok ? seq.map(([n, d]) => `${n} ${d}`).join(" → ") + "." : `Out of order: ${seq.map(([n, d]) => `${n} ${d}`).join(", ")}.`, f),
      );
    }
  }

  // C8 bill month within 45 days of reading date
  {
    const f: (keyof Level1)[] = ["bill_month", "reading_date"];
    const title = "Bill month matches the reading date";
    if (l.bill_month === null || l.reading_date === null) {
      checks.push(mk("C8", title, "skipped", "The bill month or reading date isn't printed.", f));
    } else {
      const [y, m] = l.bill_month.split("-").map(Number);
      const start = Date.UTC(y, m - 1, 1) / 86_400_000;
      const end = Date.UTC(y, m, 0) / 86_400_000;
      const r = day(l.reading_date);
      const dist = r < start ? start - r : r > end ? r - end : 0;
      const ok = dist <= 45;
      checks.push(
        mk("C8", title, ok ? "pass" : "fail",
          ok ? `Read on ${l.reading_date}, billed for ${l.bill_month}.` : `Read on ${l.reading_date}, ${Math.round(dist)} days from the bill month ${l.bill_month}.`, f),
      );
    }
  }

  return checks;
}

export function checkSummary(checks: Check[]): { passed: number; failed: number; applicable: number } {
  const passed = checks.filter((c) => c.status === "pass").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  return { passed, failed, applicable: passed + failed };
}
