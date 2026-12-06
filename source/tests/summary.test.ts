import { describe, expect, it } from "vitest";
import { glanceTiles, moneySplit, payInfo } from "@/lib/summary";
import { emptyLevel1, type BillFacts } from "@/core/schema";
import { runChecks } from "@/core/validate";

const base = (over: Partial<BillFacts["level1"]> = {}): BillFacts => {
  const level1 = { ...emptyLevel1(), ...over };
  return {
    id: "x", fileName: "x.png", imageHash: "x", level1, labels: { charges: [], taxes: [] }, taxesCombined: false, multiplyingFactor: null,
    history: [], otherPrinted: [], transcript: "", checks: runChecks(level1), unreadable: [], notes: "", isElectricityBill: true, reread: null, votes: 1, model: "m", extractedAt: "",
  };
};

describe("bill statement", () => {
  it("always shows the same six tiles, empty bill or full bill", () => {
    const empty = glanceTiles(base());
    const full = glanceTiles(base({ units_consumed: 151, current_bill: 3430, total_taxes: 570, arrears: 500 }));
    expect(empty.map((t) => t.key)).toEqual(full.map((t) => t.key));
    expect(empty).toHaveLength(6);
    expect(empty.every((t) => t.value === null)).toBe(true);
    expect(full.find((t) => t.key === "earlier")).toMatchObject({ value: "PKR 500", tone: "owe" });
    expect(full.find((t) => t.key === "taxes")!.note).toBe("17% of this month's bill");
  });
  it("colours a credit green and a tiny remainder plain", () => {
    expect(glanceTiles(base({ arrears: -500 })).find((t) => t.key === "earlier")!.tone).toBe("credit");
    expect(glanceTiles(base({ arrears: -0.53 })).find((t) => t.key === "earlier")).toMatchObject({ value: "Nothing", tone: "plain" });
  });
  it("works out the late cost", () => {
    expect(payInfo(base({ payable_within_due_date: 3430, payable_after_due_date: 3716 }))).toMatchObject({ kind: "pay", lateExtra: 286 });
  });
  it("says nothing to pay when a credit covers the bill", () => {
    expect(payInfo(base({ payable_within_due_date: 0, arrears: -91877.02, current_bill: 45570.25 }))).toMatchObject({ kind: "nothing", credit: 91877.02 });
  });
  it("splits the payable into parts that add up, naming FPA billed after the subtotal", () => {
    const f = base({
      total_charges: 2770, total_taxes: 498, current_bill: 3267, arrears: 0, payable_within_due_date: 3535,
      charges: [{ type: "energy", amount: 6102 }, { type: "subsidy", amount: -3332 }, { type: "fpa", amount: 267 }],
    });
    const s = moneySplit(f)!;
    expect(s.parts.map((p) => p.key)).toEqual(["electricity", "taxes", "fpa"]);
    expect(s.total).toBe(3535);
  });
});
