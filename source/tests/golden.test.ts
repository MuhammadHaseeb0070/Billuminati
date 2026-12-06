import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { coerceRaw } from "@/core/extract";
import { normalizeExtraction } from "@/core/normalize";
import { RawExtractionSchema } from "@/core/schema";
import { computeMetrics, metricValue } from "@/core/metrics";

// Golden check from the participant guide (KESC_0008). Runs on a recorded fixture: no API call.
describe("golden KESC_0008", () => {
  const raw = RawExtractionSchema.parse(coerceRaw(JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/KESC_0008.raw.json"), "utf8"))));
  const n = normalizeExtraction(raw, "KESC_0008.png");

  it("matches the guide values", () => {
    expect(n.level1.provider).toBe("KE");
    expect(n.level1.tariff).toBe("A1-R");
    expect(n.level1.sanctioned_load_kw).toBe(3);
    expect(n.level1.current_bill).toBe(3430.24);
    expect(n.level1.units_consumed).toBe(151);
    expect(n.level1.taxes).toEqual([
      { type: "gst", amount: 520.21 },
      { type: "electricity_duty", amount: 29.41 },
      { type: "municipal_tax", amount: 20 },
    ]);
    expect(n.level1.total_taxes).toBe(569.62);
  });
  it("history has Jul 2025 = 239 and Aug 2025 = 203", () => {
    expect(n.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ month: "2025-07", units: 239 }),
        expect.objectContaining({ month: "2025-08", units: 203 }),
      ]),
    );
  });
  it("printed split 83.39 / 16.61 is preserved and matches the computed taxes share", () => {
    expect(raw.other_printed.map((o) => o.value)).toEqual(["83.39%", "16.61%"]);
    const m = computeMetrics({ ...n, taxesCombined: n.taxesCombined });
    expect(metricValue(m, "taxes_share_of_current_bill")).toBe(16.61);
  });
});
