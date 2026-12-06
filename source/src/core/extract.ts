/**
 * image -> BillFacts. The model reads (printed strings); code normalises and checks.
 * Shared by the web app, the in-app batch runner and the CLI.
 */
import { AppError, isAppError } from "./errors";
import { chat, extractFirstJsonObject, type ChatMessage, type LlmClient } from "./llm";
import { normalizeExtraction, nullRatio, providerFromFileName, type NormalizedBill } from "./normalize";
import { EXTRACT_SYSTEM_PROMPT, extractUserText, REPAIR_PROMPT } from "./prompts/extract";
import { REREAD_SYSTEM_PROMPT, rereadUserText } from "./prompts/reread";
import { redact, redactDeep } from "./redact";
import {
  type BillFacts,
  type Check,
  type CheckId,
  type Level1,
  LEVEL1_KEYS,
  RAW_EXTRACTION_JSON_SCHEMA,
  type RawExtraction,
  RawExtractionSchema,
  orderLevel1,
} from "./schema";
import { runChecks } from "./validate";

export type ExtractStage = "reading" | "checking" | "rereading" | "ready";

export interface ExtractInput {
  /** data: URL of the prepared JPEG (EXIF-rotated, long side <= 2000 px). */
  imageDataUrl: string;
  /** SHA-256 of the ORIGINAL file bytes. */
  imageHash: string;
  fileName: string;
  client: LlmClient;
  votes?: number;
  signal?: AbortSignal;
  onStage?: (s: ExtractStage) => void;
  /** Disable the targeted re-read (tests). */
  noReread?: boolean;
}

/** Fingerprint of the extraction prompts + normaliser version: part of every cache key, so prompt changes never reuse stale results. */
function djb2(str: string): string {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
export const EXTRACT_VERSION = djb2(EXTRACT_SYSTEM_PROMPT + REREAD_SYSTEM_PROMPT + JSON.stringify(RAW_EXTRACTION_JSON_SCHEMA) + "|norm2");

type FormatMode = "json_schema" | "json_object" | "none";
/** Remember which structured-output mode each model accepted, so we don't re-probe every bill. */
const formatMemo = new Map<string, FormatMode>();

const EXTRACT_MAX_TOKENS = 4000;

/* ------------------------------------------------------------------ */
/* Coercion: tolerate small shape slips before zod                      */
/* ------------------------------------------------------------------ */

const STR_KEYS = [
  "tariff", "sanctioned_load", "previous_reading", "current_reading", "multiplying_factor", "units_consumed",
  "total_charges", "total_taxes", "current_bill", "arrears", "payable_within_due_date",
] as const;
const PI_KEYS = ["bill_month", "reading_date", "issue_date", "due_date"] as const;

function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return String(v);
  if (typeof v === "string") return v;
  return null;
}

export function coerceRaw(input: unknown): unknown {
  if (!input || typeof input !== "object") return input;
  const o = { ...(input as Record<string, unknown>) };
  o.is_electricity_bill = o.is_electricity_bill === undefined ? true : Boolean(o.is_electricity_bill);
  o.provider = s(o.provider);
  for (const k of STR_KEYS) o[k] = s(o[k]);
  for (const k of PI_KEYS) {
    const v = o[k];
    if (v && typeof v === "object") {
      const p = v as Record<string, unknown>;
      o[k] = { printed: s(p.printed), iso: s(p.iso) };
    } else o[k] = { printed: s(v), iso: null };
  }
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  o.charges = arr(o.charges)
    .filter((x) => x && typeof x === "object")
    .map((x: Record<string, unknown>) => ({ label: s(x.label) ?? "", amount: s(x.amount) ?? "", type: s(x.type) ?? "other" }));
  o.taxes = arr(o.taxes)
    .filter((x) => x && typeof x === "object")
    .map((x: Record<string, unknown>) => ({ label: s(x.label) ?? "", amount: s(x.amount) ?? "", type: s(x.type) ?? "other_tax" }));
  o.taxes_only_combined = Boolean(o.taxes_only_combined);
  const late = o.payable_after_due_date;
  o.payable_after_due_date = (Array.isArray(late) ? late : late == null ? [] : [late]).map(s).filter((x): x is string => !!x);
  o.history = arr(o.history)
    .filter((x) => x && typeof x === "object")
    .map((x: Record<string, unknown>) => {
      const m = x.month;
      const month = m && typeof m === "object" ? { printed: s((m as Record<string, unknown>).printed) ?? "", iso: s((m as Record<string, unknown>).iso) } : { printed: s(m) ?? "", iso: null };
      return { month, units: s(x.units), amount: s(x.amount), payment: s(x.payment) };
    });
  o.other_printed = arr(o.other_printed)
    .filter((x) => x && typeof x === "object")
    .map((x: Record<string, unknown>) => ({ label: s(x.label) ?? "", value: s(x.value) ?? "" }));
  o.transcript = s(o.transcript) ?? "";
  o.unreadable = arr(o.unreadable).map(s).filter((x): x is string => !!x);
  o.notes = s(o.notes) ?? "";
  return o;
}

/* ------------------------------------------------------------------ */
/* One extraction call with structured-output fallbacks + repair        */
/* ------------------------------------------------------------------ */

function responseFormat(mode: FormatMode): Record<string, unknown> | undefined {
  if (mode === "json_schema")
    return { type: "json_schema", json_schema: { name: "raw_extraction", strict: true, schema: RAW_EXTRACTION_JSON_SCHEMA } };
  if (mode === "json_object") return { type: "json_object" };
  return undefined;
}

async function callWithFormat(
  client: LlmClient,
  messages: ChatMessage[],
  signal: AbortSignal | undefined,
  purpose: string,
  opts: { fullSchema: boolean; maxTokens?: number } = { fullSchema: true },
): Promise<string> {
  const order: FormatMode[] = opts.fullSchema ? ["json_schema", "json_object", "none"] : ["json_object", "none"];
  const memoKey = `${client.model}|${opts.fullSchema ? "full" : "partial"}`;
  const remembered = formatMemo.get(memoKey);
  const modes = remembered && order.includes(remembered) ? order.slice(order.indexOf(remembered)) : order;
  let lastErr: unknown;
  for (const mode of modes) {
    try {
      const res = await chat(
        client,
        { model: client.model, messages, temperature: 0, max_tokens: opts.maxTokens ?? EXTRACT_MAX_TOKENS, response_format: responseFormat(mode) },
        { signal, purpose },
      );
      formatMemo.set(memoKey, mode);
      if (!res.content.trim()) throw new AppError("bad_output", { detail: "Empty content" });
      return res.content;
    } catch (e) {
      lastErr = e;
      if (isAppError(e) && (e.code === "format_unsupported" || (e.code === "model_error" && e.status === 400))) continue;
      throw e;
    }
  }
  throw lastErr;
}

function parseRaw(text: string): { ok: true; raw: RawExtraction } | { ok: false; json: string; errors: string } {
  let obj: unknown;
  try {
    obj = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    obj = extractFirstJsonObject(text);
  }
  if (obj === null || obj === undefined) return { ok: false, json: text.slice(0, 6000), errors: "Not valid JSON." };
  const parsed = RawExtractionSchema.safeParse(coerceRaw(obj));
  if (parsed.success) return { ok: true, raw: parsed.data };
  const errors = parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
  return { ok: false, json: JSON.stringify(obj).slice(0, 12000), errors };
}

async function extractOnce(input: ExtractInput): Promise<RawExtraction> {
  const hint = providerFromFileName(input.fileName) ?? "unknown";
  const messages: ChatMessage[] = [
    { role: "system", content: EXTRACT_SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        { type: "image_url", image_url: { url: input.imageDataUrl } },
        { type: "text", text: extractUserText(hint) },
      ],
    },
  ];
  const text = await callWithFormat(input.client, messages, input.signal, "extract");
  const first = parseRaw(text);
  if (first.ok) return first.raw;

  // One repair call: text only, no image.
  const repairText = await callWithFormat(
    input.client,
    [
      { role: "system", content: EXTRACT_SYSTEM_PROMPT },
      { role: "user", content: REPAIR_PROMPT(first.json, first.errors) },
    ],
    input.signal,
    "repair",
  );
  const second = parseRaw(repairText);
  if (second.ok) return second.raw;
  throw new AppError("bad_output", { detail: second.errors });
}

/* ------------------------------------------------------------------ */
/* Targeted re-read                                                     */
/* ------------------------------------------------------------------ */

const REREAD_FIELDS: Partial<Record<CheckId, (keyof RawExtraction)[]>> = {
  C1: ["previous_reading", "current_reading", "units_consumed", "multiplying_factor"],
  C2: ["charges", "total_charges"],
  C5: ["current_bill", "arrears", "payable_within_due_date"],
};

async function targetedReread(
  input: ExtractInput,
  raw: RawExtraction,
  failed: Check[],
): Promise<{ raw: RawExtraction; fields: string[]; accepted: string[] }> {
  const keys = [...new Set(failed.flatMap((c) => REREAD_FIELDS[c.id] ?? []))];
  if (!keys.length) return { raw, fields: [], accepted: [] };
  const suspects = keys.map((k) => ({ field: String(k), firstReading: JSON.stringify(raw[k]) }));
  let text: string;
  try {
    text = await callWithFormat(
      input.client,
      [
        { role: "system", content: REREAD_SYSTEM_PROMPT },
        {
          role: "user",
          content: [
            { type: "image_url", image_url: { url: input.imageDataUrl } },
            { type: "text", text: rereadUserText(suspects, failed.map((c) => `${c.title}: ${c.detail}`), keys.map(String)) },
          ],
        },
      ],
      input.signal,
      "reread",
      { fullSchema: false, maxTokens: 2000 },
    );
  } catch (e) {
    if (isAppError(e) && e.code === "aborted") throw e;
    return { raw, fields: keys.map(String), accepted: [] };
  }

  const obj = extractFirstJsonObject(text) ?? (() => { try { return JSON.parse(text); } catch { return null; } })();
  if (!obj || typeof obj !== "object") return { raw, fields: keys.map(String), accepted: [] };

  // Accept per failed check: only if the re-read parses AND makes that check pass.
  let current = raw;
  const accepted: string[] = [];
  for (const check of failed) {
    const ks = REREAD_FIELDS[check.id];
    if (!ks) continue;
    const merged = { ...current } as Record<string, unknown>;
    for (const k of ks) if (k in (obj as Record<string, unknown>)) merged[k] = (obj as Record<string, unknown>)[k];
    const parsed = RawExtractionSchema.safeParse(coerceRaw(merged));
    if (!parsed.success) continue;
    const n = normalizeExtraction(parsed.data, input.fileName);
    const after = runChecks(n.level1, n.multiplyingFactor).find((c) => c.id === check.id);
    if (after?.status === "pass") {
      current = parsed.data;
      accepted.push(...ks.map(String));
    }
  }
  return { raw: current, fields: keys.map(String), accepted };
}

/* ------------------------------------------------------------------ */
/* Voting                                                               */
/* ------------------------------------------------------------------ */

interface Candidate {
  raw: RawExtraction;
  norm: NormalizedBill;
  passes: number;
}

export function majorityLevel1(cands: Candidate[]): { level1: Level1; base: Candidate; chargesFrom: Candidate; taxesFrom: Candidate } {
  const base = [...cands].sort((a, b) => b.passes - a.passes)[0];
  const out = {} as Record<string, unknown>;
  const pickFrom: Record<string, Candidate> = {};
  for (const k of LEVEL1_KEYS) {
    const tally = new Map<string, { n: number; passes: number; cand: Candidate }>();
    for (const c of cands) {
      const key = JSON.stringify(c.norm.level1[k]);
      const t = tally.get(key);
      if (t) {
        t.n++;
        t.passes = Math.max(t.passes, c.passes);
      } else tally.set(key, { n: 1, passes: c.passes, cand: c });
    }
    const best = [...tally.entries()].sort((a, b) => b[1].n - a[1].n || b[1].passes - a[1].passes)[0];
    out[k] = JSON.parse(best[0]);
    pickFrom[k] = best[1].cand;
  }
  return { level1: orderLevel1(out as Level1), base, chargesFrom: pickFrom.charges, taxesFrom: pickFrom.taxes };
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                   */
/* ------------------------------------------------------------------ */

export async function extractBill(input: ExtractInput): Promise<BillFacts> {
  const votes = Math.max(1, Math.min(5, input.votes ?? 1));
  input.onStage?.("reading");

  const raws = await Promise.all(Array.from({ length: votes }, () => extractOnce(input)));

  input.onStage?.("checking");
  let cands: Candidate[] = raws.map((raw) => {
    const norm = normalizeExtraction(raw, input.fileName);
    const passes = runChecks(norm.level1, norm.multiplyingFactor).filter((c) => c.status === "pass").length;
    return { raw, norm, passes };
  });

  let reread: BillFacts["reread"] = null;
  if (votes === 1 && !input.noReread && cands[0].raw.is_electricity_bill) {
    const checks = runChecks(cands[0].norm.level1, cands[0].norm.multiplyingFactor);
    const failed = checks.filter((c) => c.status === "fail" && REREAD_FIELDS[c.id]);
    if (failed.length) {
      input.onStage?.("rereading");
      const r = await targetedReread(input, cands[0].raw, failed);
      reread = { fields: r.fields, accepted: r.accepted };
      if (r.accepted.length) {
        const norm = normalizeExtraction(r.raw, input.fileName);
        cands = [{ raw: r.raw, norm, passes: runChecks(norm.level1, norm.multiplyingFactor).filter((c) => c.status === "pass").length }];
      }
    }
  }

  const { level1, base, chargesFrom, taxesFrom } = votes > 1 ? majorityLevel1(cands) : { level1: cands[0].norm.level1, base: cands[0], chargesFrom: cands[0], taxesFrom: cands[0] };
  const mf = base.norm.multiplyingFactor;
  const checks = runChecks(level1, mf);
  const raw = base.raw;

  const notes = [raw.notes, base.norm.droppedLines.length ? `Dropped lines: ${base.norm.droppedLines.join("; ")}` : ""]
    .filter(Boolean)
    .join(" ");

  const facts: BillFacts = {
    id: input.imageHash,
    fileName: input.fileName,
    imageHash: input.imageHash,
    level1,
    labels: redactDeep({ charges: chargesFrom.norm.labels.charges, taxes: taxesFrom.norm.labels.taxes }),
    taxesCombined: base.norm.taxesCombined,
    multiplyingFactor: mf,
    history: redactDeep(base.norm.history),
    otherPrinted: redactDeep(raw.other_printed.filter((o) => o.label.trim() || o.value.trim())),
    transcript: redact(raw.transcript),
    checks,
    unreadable: raw.unreadable,
    notes: redact(notes),
    isElectricityBill: raw.is_electricity_bill,
    reread,
    votes,
    model: input.client.model,
    extractedAt: new Date().toISOString(),
  };
  input.onStage?.("ready");
  return facts;
}

/** UI-level verdicts on a finished extraction. */
export function extractionProblem(f: BillFacts): AppError | null {
  if (!f.isElectricityBill) return new AppError("not_a_bill");
  // The model said "bill" but nothing a bill must have was found: treat it as no bill found.
  const l = f.level1;
  const core = [l.payable_within_due_date, l.current_bill, l.units_consumed, l.due_date, l.bill_month, l.total_charges];
  if (core.every((v) => v === null) && l.charges.length === 0) return new AppError("not_a_bill");
  if (nullRatio(f.level1) > 0.6) return new AppError("unreadable");
  return null;
}

/** Stable SHA-256 hex (WebCrypto exists in browsers and Node 20+). */
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buf as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
