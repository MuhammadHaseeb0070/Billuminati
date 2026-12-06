import { describe, expect, it } from "vitest";
import { calculate } from "@/core/calculator";

describe("calculator", () => {
  it.each([
    ["1 + 2 * 3", 7],
    ["(520.21 + 29.41 + 20) / 3430.24 * 100", 16.605835],
    ["round(569.62 / 3430.24 * 100, 2)", 16.61],
    ["mean(239, 203, 151)", 197.666667],
    ["median(1, 5, 3)", 3],
    ["sum(1, 2, 3)", 6],
    ["max(1, 9) - min(4, 2)", 7],
    ["abs(-38209)", 38209],
    ["2 ^ 10", 1024],
    ["3,430.24 - 1,000", 2430.24],
    ["-500 + 1000", 500],
  ])("%s = %s", (e, r) => expect(calculate(e)).toBeCloseTo(r, 5));

  it.each([
    "import({}, {override: true})",
    "x = 5",
    "f(x) = x^2",
    "a + 1",
    "evaluate('1+1')",
    "createUnit('foo')",
    "[1, 2, 3]",
    "5 mod 2",
    "'abc'",
    "1 == 1",
    "",
  ])("rejects %s", (e) => expect(() => calculate(e)).toThrow());
});
