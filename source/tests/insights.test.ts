import { describe, expect, it } from "vitest";
import { insights, structureLines } from "@/core/insights";
import { emptyLevel1, type BillFacts } from "@/core/schema";
import { runChecks } from "@/core/validate";

const facts = (over: Partial<BillFacts["level1"]> = {}): BillFacts => {
  const level1 = { ...emptyLevel1(), ...over };
  return {
    id: "x", fileName: "x", imageHash: "x", level1, labels: { charges: [], taxes: [] }, taxesCombined: false, multiplyingFactor: null,
    history: [], otherPrinted: [], transcript: "", checks: runChecks(level1), unreadable: [], notes: "", isElectricityBill: true, reread: null, votes: 1, model: "m", extractedAt: "",
  };
};

describe("insights", () => {
  const f = facts({ total_charges: 29807, total_taxes: 8516, current_bill: 38323, arrears: 31203, payable_within_due_date: 69897, units_consumed: 676 });
  it("separates the current bill from taxes", () => {
    const s = structureLines(f).join("\n");
    expect(s).toContain("Current bill = PKR 38,323");
    expect(s).toContain("NOT the taxes");
    expect(s).toContain("Taxes (only the tax lines) = PKR 8,516");
  });
  it("warns when taxes look like the whole current bill", () => {
    expect(structureLines(facts({ total_taxes: 38323, current_bill: 38323 })).join("\n")).toContain("WARNING");
  });
  it("flags old dues and the tax share", () => {
    const ids = insights(f).map((i) => i.id);
    expect(ids).toContain("arrears");
    expect(ids).toContain("taxes");
    expect(insights(f).find((i) => i.id === "arrears")!.text).toContain("45%");
  });
  it("says nothing when nothing stands out", () => {
    expect(insights(facts({ total_taxes: 100, current_bill: 1000, arrears: 0, payable_within_due_date: 1000 }))).toEqual([]);
  });
});
