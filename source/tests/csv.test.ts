import { describe, expect, it } from "vitest";
import { fillLevel1, fillLevel2, matchImage, parseCsv, validateOutputs, writeCsv } from "@/core/csv";
import { emptyLevel1 } from "@/core/schema";

const L1 = "bill_id,json\nKESC_0002,\nLESCO_0001,\n";
const L2 = 'bill_id,question_id,question,answer\nKESC_0002,Q1,"How much tax, in total?",\nLESCO_0001,Q1,"What is the ""FPA""?",\n';

describe("csv", () => {
  it("round-trips templates, keeps order, ids and questions", () => {
    const t1 = parseCsv(L1);
    const t2 = parseCsv(L2);
    const l1 = { ...emptyLevel1(), tariff: 'A-1a(01), "res"', charges: [{ type: "energy" as const, amount: 100 }] };
    const out1 = writeCsv(fillLevel1(t1, new Map([["KESC_0002", l1]])));
    const out2 = writeCsv(fillLevel2(t2, new Map([["KESC_0002::Q1", "PKR 1,234 in total,\nacross 3 lines."]]), "fallback"));
    const r = validateOutputs(t1, out1, t2, out2);
    expect(r).toEqual({ level1Rows: 2, level2Rows: 2 });

    const back1 = parseCsv(out1);
    expect(back1.rows.map((x) => x.bill_id)).toEqual(["KESC_0002", "LESCO_0001"]);
    expect(JSON.parse(back1.rows[0].json).tariff).toBe('A-1a(01), "res"');
    expect(JSON.parse(back1.rows[1].json)).toEqual(emptyLevel1());

    const back2 = parseCsv(out2);
    expect(back2.rows[1].question).toBe('What is the "FPA"?');
    expect(back2.rows[0].answer).toBe("PKR 1,234 in total, across 3 lines.");
    expect(back2.rows[1].answer).toBe("fallback");
    expect(out1.startsWith("\uFEFF")).toBe(false);
  });
  it("fails loudly on an empty cell", () => {
    const t2 = parseCsv(L2);
    const bad = 'bill_id,question_id,question,answer\nKESC_0002,Q1,"How much tax, in total?",\nLESCO_0001,Q1,"What is the ""FPA""?",x\n';
    expect(() => validateOutputs(parseCsv(L1), writeCsv(fillLevel1(parseCsv(L1), new Map())), t2, bad)).toThrow(/empty/);
  });
  it("matches images case-sensitive first", () => {
    expect(matchImage("KESC_0002", ["kesc_0002.PNG", "KESC_0002.jpg"])).toBe("KESC_0002.jpg");
    expect(matchImage("KESC_0002", ["kesc_0002.PNG"])).toBe("kesc_0002.PNG");
    expect(matchImage("X", ["a.png"])).toBeNull();
  });
});
