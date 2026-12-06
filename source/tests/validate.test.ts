import { describe, expect, it } from "vitest";
import { runChecks } from "@/core/validate";
import { emptyLevel1, type Level1 } from "@/core/schema";

const good = (): Level1 => ({
  ...emptyLevel1(),
  provider: "KE",
  bill_month: "2026-09",
  reading_date: "2026-09-15",
  issue_date: "2026-09-17",
  due_date: "2026-09-29",
  previous_reading: 1000,
  current_reading: 1151,
  units_consumed: 151,
  charges: [{ type: "energy", amount: 2500 }, { type: "fpa", amount: 360.62 }],
  total_charges: 2860.62,
  taxes: [{ type: "gst", amount: 520.21 }, { type: "electricity_duty", amount: 29.41 }, { type: "municipal_tax", amount: 20 }],
  total_taxes: 569.62,
  current_bill: 3430.24,
  arrears: null,
  payable_within_due_date: 3430,
  payable_after_due_date: 3773,
});

const status = (l: Level1, mf: number | null = null) => Object.fromEntries(runChecks(l, mf).map((c) => [c.id, c.status]));

describe("cross-checks C1–C8", () => {
  it("all pass on a consistent bill", () => {
    expect(status(good())).toEqual({ C1: "pass", C2: "pass", C3: "pass", C4: "pass", C5: "pass", C6: "pass", C7: "pass", C8: "pass" });
  });
  it("C1 fails on wrong units, honours MF", () => {
    expect(status({ ...good(), units_consumed: 200 }).C1).toBe("fail");
    expect(status({ ...good(), units_consumed: 302 }, 2).C1).toBe("pass");
  });
  it("C2/C3 fail when lines don't add up", () => {
    expect(status({ ...good(), total_charges: 3000 }).C2).toBe("fail");
    expect(status({ ...good(), total_taxes: 600 }).C3).toBe("fail");
  });
  it("C4 and C5", () => {
    expect(status({ ...good(), current_bill: 4000 }).C4).toBe("fail");
    expect(status({ ...good(), arrears: 4000 }).C5).toBe("fail");
    expect(status({ ...good(), arrears: 4000, payable_within_due_date: 7430.24 }).C5).toBe("pass");
    expect(status({ ...good(), arrears: -430.24, payable_within_due_date: 3000 }).C5).toBe("pass");
  });
  it("C6 late >= on time", () => {
    expect(status({ ...good(), payable_after_due_date: 3000 }).C6).toBe("fail");
  });
  it("C7 date order and C8 month distance", () => {
    expect(status({ ...good(), due_date: "2026-09-01" }).C7).toBe("fail");
    expect(status({ ...good(), bill_month: "2026-01" }).C8).toBe("fail");
    expect(status({ ...good(), bill_month: "2026-10" }).C8).toBe("pass");
  });
  it("skips when inputs are missing", () => {
    const s = status(emptyLevel1());
    expect(Object.values(s).every((v) => v === "skipped")).toBe(true);
  });
  it("never mutates values", () => {
    const l = { ...good(), units_consumed: 999 };
    runChecks(l);
    expect(l.units_consumed).toBe(999);
  });
});

describe("provider layouts that look like failures but aren't", () => {
  it("accepts FPA billed after the LESCO/IESCO subtotal (C2 and C5)", () => {
    const l = { ...emptyLevel1(), total_charges: 2770, total_taxes: 498, current_bill: 3267, arrears: 0, payable_within_due_date: 3535,
      charges: [{ type: "energy" as const, amount: 6102 }, { type: "subsidy" as const, amount: -3332 }, { type: "fpa" as const, amount: 267 }] };
    const c = runChecks(l);
    expect(c.find((x) => x.id === "C2")!.status).toBe("pass");
    expect(c.find((x) => x.id === "C5")!.status).toBe("pass");
  });
  it("accepts a credit larger than the bill printed as 0 payable", () => {
    const c = runChecks({ ...emptyLevel1(), current_bill: 45570.25, arrears: -91877.02, payable_within_due_date: 0 });
    expect(c.find((x) => x.id === "C5")!.status).toBe("pass");
  });
});
