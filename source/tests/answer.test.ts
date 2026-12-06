import { describe, expect, it } from "vitest";
import { answerQuestion, auditNumbers, numbersIn, supportedBy } from "@/core/answer";
import type { LlmClient } from "@/core/llm";
import { emptyLevel1, type BillFacts } from "@/core/schema";

const facts: BillFacts = {
  id: "h", fileName: "KESC_0008.png", imageHash: "h",
  level1: { ...emptyLevel1(), provider: "KE", current_bill: 3430.24, total_taxes: 569.62, total_charges: 2860.62,
    taxes: [{ type: "gst", amount: 520.21 }, { type: "electricity_duty", amount: 29.41 }, { type: "municipal_tax", amount: 20 }],
    payable_within_due_date: 3430, payable_after_due_date: 3773, due_date: "2026-09-22" },
  labels: { charges: [], taxes: ["Sales Tax", "Electricity Duty", "KE MUCT (KMC)"] }, taxesCombined: false, multiplyingFactor: null,
  history: [], otherPrinted: [], transcript: "", checks: [], unreadable: [], notes: "", isElectricityBill: true, reread: null, votes: 1, model: "m", extractedAt: "",
};

/** Fake transport: scripted OpenAI-format responses. */
function fakeClient(responses: object[]): LlmClient & { bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  let i = 0;
  return {
    kind: "cli", model: "test/model", bodies,
    transport: async (body) => {
      bodies.push(body);
      const r = responses[Math.min(i++, responses.length - 1)];
      return new Response(JSON.stringify(r), { status: 200, headers: { "content-type": "application/json" } });
    },
  };
}
const msg = (content: string | null, tool_calls?: object[]) => ({ choices: [{ message: { content, tool_calls }, finish_reason: tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });

describe("number audit", () => {
  it("extracts numbers with commas and decimals", () => {
    expect(numbersIn("Pay PKR 19,964 by 22 Sep; 16.6% of 3,430.24")).toEqual([19964, 22, 16.6, 3430.24]);
  });
  it("accepts rounded forms of supported numbers", () => {
    expect(supportedBy(16.6, [16.605835])).toBe(true);
    expect(supportedBy(16.61, [16.605835])).toBe(true);
    expect(supportedBy(3430, [3430.24])).toBe(true);
    expect(supportedBy(17.2, [16.605835])).toBe(false);
  });
  it("flags unsupported numbers", () => {
    expect(auditNumbers("Taxes are PKR 600.", new Set([569.62])).unsupported).toEqual(["600"]);
  });
});

describe("answerQuestion tool loop", () => {
  it("runs calculate(), then answers; CSV mode is one line", async () => {
    const client = fakeClient([
      msg(null, [{ id: "c1", type: "function", function: { name: "calculate", arguments: JSON.stringify({ expression: "569.62 / 3430.24 * 100", label: "tax share" }) } }]),
      msg("**Taxes are PKR 569.62**, which is 16.6% of this month's bill.\n\n- Sales Tax PKR 520.21"),
    ]);
    const r = await answerQuestion({ facts, question: "How much of my bill is taxes?", mode: "csv", client });
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0].result).toBeCloseTo(16.605835, 5);
    expect(r.text).toBe("Taxes are PKR 569.62, which is 16.6% of this month's bill. Sales Tax PKR 520.21");
    expect(r.audit.unsupported).toEqual([]);
    expect(r.sources.map((s) => s.id)).toContain("tax:0");
    expect((client.bodies[0].tools as unknown[]).length).toBe(1);
  });
  it("revises once when the audit finds an unsupported number", async () => {
    const client = fakeClient([msg("Taxes are PKR 600."), msg("Taxes are PKR 569.62.")]);
    const r = await answerQuestion({ facts, question: "taxes?", mode: "chat", client });
    expect(r.audit.revised).toBe(true);
    expect(r.text).toBe("Taxes are PKR 569.62.");
    expect(r.audit.stillUnsupported).toEqual([]);
  });
  it("falls back to metrics-only when tools are unsupported", async () => {
    let n = 0;
    const client: LlmClient = {
      kind: "cli", model: "m",
      transport: async (body) => {
        n++;
        if (body.tools) return new Response(JSON.stringify({ error: { code: 404, message: "No endpoints found that support tool use" } }), { status: 404 });
        return new Response(JSON.stringify(msg("The due date is 22 Sep 2026.")), { status: 200 });
      },
    };
    const r = await answerQuestion({ facts, question: "When is it due?", mode: "chat", client });
    expect(r.usedTools).toBe(false);
    expect(r.text).toContain("22 Sep 2026");
    expect(n).toBe(2);
  });
});

import { findSources } from "@/core/answer";
describe("source chips", () => {
  it("doesn't match 20 inside 2025", () => {
    const ids = findSources("July 2025 had 239 units.", facts).map((s) => s.id);
    expect(ids).not.toContain("tax:2");
  });
  it("matches a printed amount", () => {
    expect(findSources("Sales tax is PKR 520.21.", facts).map((s) => s.id)).toContain("tax:0");
  });
});
