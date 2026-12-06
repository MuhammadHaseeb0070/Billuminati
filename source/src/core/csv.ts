/**
 * Read the challenge templates and write level1.csv / level2.csv.
 * Order, columns, ids and question text are never touched. Every cell is quoted (valid CSV).
 */
import Papa from "papaparse";
import { AppError } from "./errors";
import { emptyLevel1, type Level1, Level1Schema, level1ToJson } from "./schema";

export interface CsvTable {
  fields: string[];
  rows: Record<string, string>[];
}

export function parseCsv(text: string): CsvTable {
  const clean = text.replace(/^\uFEFF/, "");
  const res = Papa.parse<Record<string, string>>(clean, { header: true, skipEmptyLines: true });
  if (res.errors.length && !res.data.length) throw new AppError("bad_output", { message: `Could not read CSV: ${res.errors[0].message}` });
  return { fields: res.meta.fields ?? [], rows: res.data.map((r) => ({ ...r })) };
}

export function writeCsv(t: CsvTable): string {
  // Header row unquoted (as in the templates); data cells always quoted.
  const header = Papa.unparse([t.fields], { quotes: false, newline: "\n" });
  const body = t.rows.length ? Papa.unparse(t.rows.map((r) => t.fields.map((f) => r[f] ?? "")), { quotes: true, newline: "\n" }) + "\n" : "";
  return header + "\n" + body;
}

const find = (fields: string[], preferred: string[], fallback: (fs: string[]) => string | undefined) =>
  preferred.map((p) => fields.find((f) => f.trim().toLowerCase() === p)).find(Boolean) ?? fallback(fields);

export function level1Columns(fields: string[]) {
  const id = find(fields, ["bill_id", "id", "bill"], (fs) => fs[0]);
  const json = find(fields, ["json", "level1_json", "level1", "output", "extraction"], (fs) => fs.find((f) => /json/i.test(f)) ?? fs[fs.length - 1]);
  if (!id || !json || id === json) throw new AppError("bad_output", { message: `level1 template needs a bill id column and a JSON column (found: ${fields.join(", ")})` });
  return { id, json };
}

export function level2Columns(fields: string[]) {
  const id = find(fields, ["bill_id", "id", "bill"], (fs) => fs[0]);
  const qid = find(fields, ["question_id", "qid"], (fs) => fs.find((f) => /question.?id/i.test(f)));
  const question = find(fields, ["question"], (fs) => fs.find((f) => /^question$/i.test(f.trim())));
  const answer = find(fields, ["answer", "response", "level2_answer"], (fs) => fs.find((f) => /answer/i.test(f)) ?? fs[fs.length - 1]);
  if (!id || !answer || !question) throw new AppError("bad_output", { message: `level2 template needs bill_id, question and answer columns (found: ${fields.join(", ")})` });
  return { id, qid: qid ?? null, question, answer };
}

/** bill_id -> image file name: case-sensitive first, then case-insensitive. */
export function matchImage(billId: string, fileNames: string[]): string | null {
  const stem = (n: string) => n.replace(/\.[^.]+$/, "");
  return fileNames.find((n) => stem(n) === billId) ?? fileNames.find((n) => stem(n).toLowerCase() === billId.toLowerCase()) ?? null;
}

export function fillLevel1(template: CsvTable, results: Map<string, Level1 | null>): CsvTable {
  const { id, json } = level1Columns(template.fields);
  return {
    fields: template.fields,
    rows: template.rows.map((r) => ({ ...r, [json]: level1ToJson(results.get(r[id]) ?? emptyLevel1()) })),
  };
}

export const answerKey = (billId: string, row: Record<string, string>, qidCol: string | null, qCol: string) =>
  `${billId}::${qidCol ? row[qidCol] : row[qCol]}`;

export function fillLevel2(template: CsvTable, answers: Map<string, string>, fallback: string): CsvTable {
  const c = level2Columns(template.fields);
  return {
    fields: template.fields,
    rows: template.rows.map((r) => {
      const a = (answers.get(answerKey(r[c.id], r, c.qid, c.question)) ?? "").replace(/\s+/g, " ").trim();
      return { ...r, [c.answer]: a || fallback };
    }),
  };
}

/** Re-read written files and assert everything the judges check. Throws on the first problem. */
export function validateOutputs(l1Template: CsvTable, l1Text: string, l2Template: CsvTable, l2Text: string): { level1Rows: number; level2Rows: number } {
  const problems: string[] = [];
  const l1 = parseCsv(l1Text);
  const l2 = parseCsv(l2Text);

  if (l1.rows.length !== l1Template.rows.length) problems.push(`level1.csv has ${l1.rows.length} rows, template has ${l1Template.rows.length}`);
  if (l2.rows.length !== l2Template.rows.length) problems.push(`level2.csv has ${l2.rows.length} rows, template has ${l2Template.rows.length}`);
  if (l1.fields.join("|") !== l1Template.fields.join("|")) problems.push("level1.csv columns differ from the template");
  if (l2.fields.join("|") !== l2Template.fields.join("|")) problems.push("level2.csv columns differ from the template");

  const c1 = level1Columns(l1Template.fields);
  l1.rows.forEach((r, i) => {
    const t = l1Template.rows[i];
    if (!t) return;
    for (const f of l1Template.fields) if (f !== c1.json && r[f] !== t[f]) problems.push(`level1 row ${i + 1}: ${f} changed`);
    const cell = r[c1.json];
    if (!cell) problems.push(`level1 row ${i + 1}: empty JSON`);
    else if (/\n/.test(cell)) problems.push(`level1 row ${i + 1}: JSON has a line break`);
    else {
      try {
        const parsed = Level1Schema.safeParse(JSON.parse(cell));
        if (!parsed.success) problems.push(`level1 row ${i + 1}: ${parsed.error.issues[0].path.join(".")} ${parsed.error.issues[0].message}`);
      } catch {
        problems.push(`level1 row ${i + 1}: JSON does not parse`);
      }
    }
  });

  const c2 = level2Columns(l2Template.fields);
  l2.rows.forEach((r, i) => {
    const t = l2Template.rows[i];
    if (!t) return;
    for (const f of l2Template.fields) if (f !== c2.answer && r[f] !== t[f]) problems.push(`level2 row ${i + 1}: ${f} changed`);
    if (!r[c2.answer]?.trim()) problems.push(`level2 row ${i + 1}: empty answer`);
  });
  for (const [name, t] of [["level1", l1], ["level2", l2]] as const)
    t.rows.forEach((r, i) => t.fields.forEach((f) => { if (r[f] === undefined || r[f] === "") problems.push(`${name} row ${i + 1}: empty cell in ${f}`); }));

  if (problems.length) throw new AppError("bad_output", { message: `CSV validation failed:\n- ${[...new Set(problems)].slice(0, 30).join("\n- ")}` });
  return { level1Rows: l1.rows.length, level2Rows: l2.rows.length };
}
