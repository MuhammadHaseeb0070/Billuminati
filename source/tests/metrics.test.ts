import { describe, expect, it } from "vitest";
import { computeMetrics, metricValue } from "@/core/metrics";
import { emptyLevel1 } from "@/core/schema";

const facts = () => ({
  level1: {
    ...emptyLevel1(),
    bill_month: "2026-09",
    reading_date: "2026-09-15",
    issue_date: "2026-09-17",
    due_date: "2026-09-29",
    previous_reading: 1000,
    current_reading: 1151,
    units_consumed: 151,
    charges: [{ type: "energy" as const, amount: 2500 }, { type: "fpa" as const, amount: 360.62 }],
    total_charges: 2860.62,
    taxes: [{ type: "gst" as const, amount: 520.21 }, { type: "electricity_duty" as const, amount: 29.41 }, { type: "municipal_tax" as const, amount: 20 }],
    total_taxes: 569.62,
    current_bill: 3430.24,
    arrears: 1000,
    payable_within_due_date: 4430,
    payable_after_due_date: 4773,
  },
  labels: { charges: ["Energy", "FPA"], taxes: ["GST", "ED", "KMC"] },
  multiplyingFactor: null,
  taxesCombined: false,
  history: [
    { month: "2025-09", monthLabel: "Sep 25", units: 180, amount: null },
    { month: "2026-07", monthLabel: "Jul 26", units: 300, amount: null },
    { month: "2026-08", monthLabel: "Aug 26", units: 120, amount: null },
    { month: "2026-09", monthLabel: "Sep 26", units: 151, amount: null },
  ],
});

describe("metrics", () => {
  const m = computeMetrics(facts());
  it("shares", () => {
    expect(metricValue(m, "taxes_share_of_current_bill")).toBe(16.61);
    expect(metricValue(m, "charges_share_of_current_bill")).toBe(83.39);
  });
  it("late penalty and dates", () => {
    expect(metricValue(m, "late_payment_extra")).toBe(343);
    expect(metricValue(m, "days_issue_to_due")).toBe(12);
    expect(metricValue(m, "days_reading_to_issue")).toBe(2);
  });
  it("history counts and averages", () => {
    expect(metricValue(m, "history_months_count")).toBe(4);
    expect(metricValue(m, "history_average_units")).toBe(187.75);
    expect(metricValue(m, "history_median_units")).toBe(165.5);
    expect(metricValue(m, "history_months_above_200_units")).toBe(1);
    expect(metricValue(m, "history_months_above_100_units")).toBe(4);
    expect(metricValue(m, "history_max_units")).toBe(300);
    expect(metricValue(m, "same_month_last_year_units")).toBe(180);
    expect(metricValue(m, "month_on_month_change_units")).toBe(31);
    expect(metricValue(m, "history_average_units_excluding_current_month")).toBe(200);
  });
  it("units, per-unit, arrears", () => {
    expect(metricValue(m, "units_from_readings")).toBe(151);
    expect(metricValue(m, "effective_cost_per_unit")).toBe(22.72);
    expect(metricValue(m, "energy_charge_per_unit")).toBe(16.56);
    expect(metricValue(m, "arrears_share_of_payable")).toBe(22.57);
  });
});
