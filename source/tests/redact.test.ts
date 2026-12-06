import { describe, expect, it } from "vitest";
import { redact } from "@/core/redact";

describe("redaction", () => {
  it("removes CNIC, long references and labelled names", () => {
    const t = "Name: Muhammad Ali Khan\nCNIC 35202-1234567-1\nReference No: 14 11234 1234567 U\nAccount 0400012345678\nMobile 0300-1234567";
    const r = redact(t);
    expect(r).not.toContain("Muhammad");
    expect(r).not.toContain("35202-1234567-1");
    expect(r).not.toContain("1234567 U");
    expect(r).not.toContain("0400012345678");
    expect(r).not.toContain("0300-1234567");
  });
  it("keeps amounts, dates, tariff and readings", () => {
    const t = "Tariff Name: A1-R. Pay PKR 19,964 by 22-SEP-26. Units 151. Current bill 3,430.24. Reading 12345";
    expect(redact(t)).toBe(t);
  });
  it("redacts values known to be PII", () => {
    expect(redact("Bill for Ahmed Raza, House 12", ["Ahmed Raza"])).toBe("Bill for [hidden], House 12");
  });
  it("does not touch already-redacted values", () => {
    expect(redact("Name: [REDACTED]")).toBe("Name: [REDACTED]");
  });
});
