import { describe, expect, it } from "vitest";
import {
  normalizeExtraction,
  parseAmount,
  parseLoadKw,
  parseNumber,
  parsePrintedDate,
  parsePrintedMonth,
  normalizeDate,
  normalizeTariff,
  providerFromFileName,
} from "@/core/normalize";
import { RawExtractionSchema } from "@/core/schema";
import { coerceRaw } from "@/core/extract";

describe("parseAmount (table 4.5)", () => {
  it.each([
    ["Rs. 19,964", 19964],
    ["38209CR", -38209],
    ["38,209CR", -38209],
    ["3,430.24", 3430.24],
    ["(500)", -500],
    ["-500", -500],
    ["1,234.50CR", -1234.5],
    ["CR 1,200", -1200],
    ["PKR 12,345", 12345],
    ["12,345 DR", 12345],
    ["1,234/-", 1234],
    ["500-", -500],
    ["−250", -250],
    ["0.00", 0],
  ])("%s -> %s", (input, expected) => expect(parseAmount(input)).toBe(expected));

  it.each(["", "-", "--", "N/A", "  ", null, undefined])("empty %s -> null", (input) => expect(parseAmount(input as string)).toBeNull());
});

describe("parseNumber / load / tariff", () => {
  it("readings strip commas and spaces", () => {
    expect(parseNumber("12,345")).toBe(12345);
    expect(parseNumber("12 345")).toBe(12345);
    expect(parseNumber("-")).toBeNull();
    expect(parseNumber("151")).toBe(151);
  });
  it("sanctioned load", () => {
    expect(parseLoadKw("3.00 kW")).toBe(3);
    expect(parseLoadKw("3")).toBe(3);
    expect(parseLoadKw("5000 W")).toBe(5);
    expect(parseLoadKw("1.5KW")).toBe(1.5);
    expect(parseLoadKw("")).toBeNull();
  });
  it("tariff keeps case and punctuation", () => {
    expect(normalizeTariff("  A-1a(01)  ")).toBe("A-1a(01)");
    expect(normalizeTariff("A1-R   Residential")).toBe("A1-R Residential");
    expect(normalizeTariff("-")).toBeNull();
  });
});

describe("dates", () => {
  it.each([
    ["22-SEP-26", "2026-09-22"],
    ["22 Sep 2026", "2026-09-22"],
    ["22nd Sep 2026", "2026-09-22"],
    ["05/09/26", "2026-09-05"],
    ["05.09.2026", "2026-09-05"],
    ["5-9-2026", "2026-09-05"],
    ["Sep 22, 2026", "2026-09-22"],
    ["2026-09-22", "2026-09-22"],
    ["22-Sept-2026", "2026-09-22"],
  ])("%s -> %s", (input, expected) => expect(parsePrintedDate(input)).toBe(expected));

  it("rejects impossible dates", () => {
    expect(parsePrintedDate("31/02/26")).toBeNull();
    expect(parsePrintedDate("garbage")).toBeNull();
  });
  it("falls back to the model iso only if valid", () => {
    expect(normalizeDate({ printed: "illegible", iso: "2026-09-22" })).toBe("2026-09-22");
    expect(normalizeDate({ printed: null, iso: "2026-13-01" })).toBeNull();
    expect(normalizeDate({ printed: "05/09/26", iso: "2026-05-09" })).toBe("2026-09-05");
  });
  it.each([
    ["MAR 2026", "2026-03"],
    ["SEP-2026", "2026-09"],
    ["Sep 26", "2026-09"],
    ["September 2026", "2026-09"],
    ["03/2026", "2026-03"],
    ["2026-03", "2026-03"],
    ["Jul-25", "2025-07"],
  ])("month %s -> %s", (input, expected) => expect(parsePrintedMonth(input)).toBe(expected));
});

describe("provider hint", () => {
  it("maps file prefixes", () => {
    expect(providerFromFileName("KESC_0002.png")).toBe("KE");
    expect(providerFromFileName("LESCO_0001.jpg")).toBe("LESCO");
    expect(providerFromFileName("data/IESCO_0003.jpeg")).toBe("IESCO");
    expect(providerFromFileName("bill.png")).toBeNull();
  });
});

const baseRaw = () =>
  RawExtractionSchema.parse(
    coerceRaw({
      is_electricity_bill: true,
      provider: null,
      tariff: "A1-R",
      sanctioned_load: "3 kW",
      bill_month: { printed: "SEP 26", iso: null },
      reading_date: { printed: "15-SEP-26", iso: null },
      issue_date: { printed: "17-SEP-26", iso: null },
      due_date: { printed: "29-SEP-26", iso: null },
      previous_reading: "1,000",
      current_reading: "1,151",
      units_consumed: "151",
      charges: [
        { label: "Energy charges", amount: "2,500.00", type: "energy" },
        { label: "Fixed", amount: "0.00", type: "fixed" },
        { label: "Govt subsidy", amount: "500", type: "subsidy" },
        { label: "FPA", amount: "380.62", type: "fpa" },
      ],
      total_charges: "2,380.62",
      taxes: [{ label: "GST", amount: "520.21", type: "gst" }],
      taxes_only_combined: false,
      total_taxes: "520.21",
      current_bill: "2,900.83",
      arrears: "-",
      payable_within_due_date: "2,901",
      payable_after_due_date: ["3,100", "3,200"],
      history: [
        { month: { printed: "AUG 25", iso: null }, units: "203", amount: null },
        { month: { printed: "JUL 25", iso: null }, units: "239", amount: null },
      ],
      other_printed: [],
      transcript: "",
      unreadable: [],
      notes: "",
    }),
  );

describe("normalizeExtraction", () => {
  it("applies every rule", () => {
    const n = normalizeExtraction(baseRaw(), "KESC_0001.png");
    expect(n.level1.provider).toBe("KE"); // from file name
    expect(n.level1.sanctioned_load_kw).toBe(3);
    expect(n.level1.bill_month).toBe("2026-09");
    expect(n.level1.charges).toEqual([
      { type: "energy", amount: 2500 },
      { type: "subsidy", amount: -500 },
      { type: "fpa", amount: 380.62 },
    ]);
    expect(n.labels.charges).toEqual(["Energy charges", "Govt subsidy", "FPA"]);
    expect(n.level1.arrears).toBeNull();
    expect(n.level1.payable_after_due_date).toBe(3200);
    expect(n.history.map((h) => h.month)).toEqual(["2025-07", "2025-08"]); // oldest first
    expect(Object.keys(n.level1)).toEqual([
      "provider", "tariff", "sanctioned_load_kw", "bill_month", "reading_date", "issue_date", "due_date",
      "previous_reading", "current_reading", "units_consumed", "charges", "total_charges", "taxes", "total_taxes",
      "current_bill", "arrears", "payable_within_due_date", "payable_after_due_date",
    ]);
  });
  it("combined taxes -> taxes []", () => {
    const raw = { ...baseRaw(), taxes_only_combined: true };
    const n = normalizeExtraction(raw);
    expect(n.level1.taxes).toEqual([]);
    expect(n.level1.total_taxes).toBe(520.21);
  });
  it("no late amounts -> null", () => {
    const n = normalizeExtraction({ ...baseRaw(), payable_after_due_date: [] });
    expect(n.level1.payable_after_due_date).toBeNull();
  });
  it("unknown types fall back to other", () => {
    const raw = RawExtractionSchema.parse(coerceRaw({ ...baseRaw(), charges: [{ label: "X", amount: "10", type: "weird" }] }));
    expect(normalizeExtraction(raw).level1.charges).toEqual([{ type: "other", amount: 10 }]);
  });
});

describe("net-metering signs", () => {
  it("keeps a leading minus on units", () => {
    expect(parseNumber("-142")).toBe(-142);
    expect(parseNumber("-1,955")).toBe(-1955);
    expect(parseNumber("1,017")).toBe(1017);
  });
  it("NOT TO BE PAID is not an amount", () => {
    expect(parseAmount("NOT TO BE PAID")).toBeNull();
  });
});

import { inferHistoryYears } from "@/core/normalize";
describe("history year inference (bar charts)", () => {
  it("fills years backwards from dated rows when month names agree", () => {
    const rows = ["Nov", "Dec", "Jan 2026", "Feb 2026"].map((l, i) => ({ month: i >= 2 ? `2026-0${i - 1}` : null, monthLabel: l, units: 100 + i, amount: null }));
    expect(inferHistoryYears(rows).map((r) => r.month)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
  it("leaves a row null when the name doesn't match", () => {
    const rows = [{ month: null, monthLabel: "Jul", units: 1, amount: null }, { month: "2026-01", monthLabel: "Jan 26", units: 2, amount: null }];
    expect(inferHistoryYears(rows)[0].month).toBeNull();
  });
});

describe("repeated subtotal row", () => {
  it("keeps one line when two charge rows equal the printed subtotal", () => {
    const raw = RawExtractionSchema.parse(coerceRaw({ ...baseRaw(), total_charges: "29,807", charges: [
      { label: "Total Electricity Charges", type: "energy", amount: "29,807" },
      { label: "Net Electricity Charges", type: "energy", amount: "29,807" },
      { label: "Total FPA", type: "fpa", amount: "370.76" } ] }));
    const n = normalizeExtraction(raw);
    expect(n.level1.charges.map((c) => c.amount)).toEqual([29807, 370.76]);
  });
});
