/**
 * question -> grounded answer. Same function serves the chat and the 120 level2.csv rows.
 * Numbers come from code: precomputed metrics or the calculate() tool. A deterministic number
 * audit checks every number in the answer and triggers one revision if something is unsupported.
 */
import { calculate } from "./calculator";
import { buildBillContext } from "./context";
import { AppError, isAppError } from "./errors";
import { chat, type ChatMessage, type LlmClient, type ToolCall, type Usage } from "./llm";
import { CHARGE_TYPE_LABEL, computeMetrics, metricsToText, monthName, TAX_TYPE_LABEL, type Metric } from "./metrics";
import { answerSystemPrompt, CALCULATE_TOOL, FORCE_FINAL_PROMPT, REVISE_NUMBERS_PROMPT, type AnswerMode } from "./prompts/answer";
import { redact } from "./redact";
import type { BillFacts, Level1 } from "./schema";

export const MAX_TOOL_ROUNDS = 6;
export const HISTORY_TURNS = 8;
export const CSV_FALLBACK_ANSWER = "I couldn't answer this from the bill because the bill could not be read clearly.";

export interface ToolStep {
  label: string;
  expression: string;
  result?: number;
  error?: string;
}

export interface Source {
  /** e.g. "charge:2", "tax:0", "field:due_date", "history:2025-07" */
  id: string;
  label: string;
}

export interface AnswerResult {
  text: string;
  steps: ToolStep[];
  sources: Source[];
  audit: { checked: number; unsupported: string[]; revised: boolean; stillUnsupported: string[] };
  usedTools: boolean;
  usage: Usage;
  model: string;
}

export interface AnswerInput {
  facts: BillFacts | BillFacts[];
  question: string;
  mode: AnswerMode;
  client: LlmClient;
  /** Prior conversation, oldest first (chat only). Only the last HISTORY_TURNS exchanges are sent. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** Re-attach the bill image (ANSWER_WITH_IMAGE). */
  imageDataUrl?: string;
  signal?: AbortSignal;
  onToken?: (delta: string) => void;
  /** Streaming text must be discarded (tool round started or revision begins). */
  onReset?: () => void;
  onStep?: (s: ToolStep) => void;
  onStatus?: (s: "thinking" | "calculating" | "writing" | "checking" | "revising") => void;
  /** Cache of context strings so they are built once per bill. */
  contextCache?: Map<string, string>;
}

/* ------------------------------------------------------------------ */
/* Number audit                                                         */
/* ------------------------------------------------------------------ */

const NUM_RE = /(?<![\w.])-?\d[\d,]*(?:\.\d+)?/g;

export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(NUM_RE)) {
    const raw = m[0].replace(/,/g, "");
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(Math.abs(n));
  }
  return out;
}

function decimals(n: number): number {
  const s = String(n);
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
}

export function supportedBy(n: number, allowed: Set<number> | number[]): boolean {
  const list = Array.isArray(allowed) ? allowed : [...allowed];
  const d = decimals(n);
  const f = 10 ** d;
  for (const v0 of list) {
    const v = Math.abs(v0);
    if (Math.abs(v - n) < 1e-6) return true;
    if (Math.abs(Math.round(v * f) / f - n) < 1e-6) return true;
    // truncated display (e.g. 16.6 for 16.66) or one-decimal rounding of a percentage
    if (Math.abs(Math.trunc(v * f) / f - n) < 1e-6) return true;
  }
  return false;
}

export function allowedNumbers(facts: BillFacts[], metrics: Metric[], steps: ToolStep[], question: string, priorText = ""): Set<number> {
  const set = new Set<number>();
  const addNum = (n: unknown) => {
    if (typeof n === "number" && Number.isFinite(n)) set.add(Math.abs(n));
  };
  for (let i = 0; i <= 12; i++) set.add(i);
  set.add(100);
  set.add(1000);
  for (const f of facts) {
    const l = f.level1;
    for (const [k, v] of Object.entries(l) as [keyof Level1, unknown][]) {
      if (typeof v === "number") addNum(v);
      if (typeof v === "string" && /date|month/.test(k)) v.split("-").map(Number).forEach(addNum);
    }
    l.charges.forEach((c) => addNum(c.amount));
    l.taxes.forEach((t) => addNum(t.amount));
    f.history.forEach((h) => {
      addNum(h.units);
      addNum(h.amount);
      if (h.month) h.month.split("-").map(Number).forEach(addNum);
    });
    addNum(f.multiplyingFactor);
    for (const o of f.otherPrinted) numbersIn(`${o.label} ${o.value}`).forEach(addNum);
    numbersIn(f.transcript).forEach(addNum);
    // labels like "Variable upto 200 units"
    [...f.labels.charges, ...f.labels.taxes].forEach((lb) => numbersIn(lb).forEach(addNum));
    if (l.tariff) numbersIn(l.tariff).forEach(addNum);
  }
  metrics.forEach((m) => {
    addNum(m.value);
    numbersIn(m.name).forEach(addNum);
  });
  steps.forEach((s) => {
    addNum(s.result);
    numbersIn(s.expression).forEach(addNum);
  });
  numbersIn(question).forEach(addNum);
  numbersIn(priorText).forEach(addNum);
  return set;
}

export function auditNumbers(text: string, allowed: Set<number>): { checked: number; unsupported: string[] } {
  const nums = numbersIn(text);
  const unsupported = [...new Set(nums.filter((n) => !supportedBy(n, allowed)).map((n) => String(n)))];
  return { checked: nums.length, unsupported };
}

/* ------------------------------------------------------------------ */
/* Sources (chips)                                                      */
/* ------------------------------------------------------------------ */

const fmtAmount = (n: number) => Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function findSources(text: string, facts: BillFacts): Source[] {
  const t = text.toLowerCase();
  const plain = t.replace(/,/g, "");
  const out: Source[] = [];
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const num = (x: string) => new RegExp(`(?<![\\d.,])${esc(x)}(?![\\d]|[.,]\\d)`);
  // Only amounts >= 10 are matched by value; small numbers (MF, load, day counts) collide too easily.
  const has = (n: number | null) => n !== null && Math.abs(n) >= 10 && (num(fmtAmount(n)).test(t) || num(String(Math.abs(n))).test(plain));
  const l = facts.level1;

  l.charges.forEach((c, i) => {
    const label = facts.labels.charges[i] ?? CHARGE_TYPE_LABEL[c.type];
    if (has(c.amount) || (label.length > 3 && t.includes(label.toLowerCase()))) out.push({ id: `charge:${i}`, label });
  });
  l.taxes.forEach((x, i) => {
    const label = facts.labels.taxes[i] ?? TAX_TYPE_LABEL[x.type];
    if (has(x.amount) || (label.length > 3 && t.includes(label.toLowerCase()))) out.push({ id: `tax:${i}`, label });
  });
  const fields: [keyof Level1, string, RegExp][] = [
    ["payable_within_due_date", "Payable within due date", /payable|pay by|within (the )?due/],
    ["payable_after_due_date", "Payable after due date", /after (the )?due|late/],
    ["due_date", "Due date", /due date|due on/],
    ["units_consumed", "Units consumed", /\bunits?\b/],
    ["current_bill", "Current bill", /current bill|this month'?s bill/],
    ["arrears", "Arrears", /arrear/],
    ["total_taxes", "Total taxes", /\btax(es)?\b/],
    ["total_charges", "Total charges", /total charges/],
    ["tariff", "Tariff", /tariff/],
    ["sanctioned_load_kw", "Sanctioned load", /sanctioned load/],
    ["current_reading", "Meter readings", /reading/],
  ];
  for (const [k, label, re] of fields) {
    const v = l[k];
    if (typeof v === "number" ? has(v) || re.test(t) : v !== null && re.test(t)) out.push({ id: `field:${k}`, label });
  }
  facts.history.forEach((h) => {
    if (!h.month) return;
    const short = monthName(h.month).toLowerCase();
    const long = monthName(h.month, true).toLowerCase();
    if (t.includes(short) || t.includes(long)) out.push({ id: `history:${h.month}`, label: `History: ${monthName(h.month)}` });
  });
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true))).slice(0, 8);
}

/* ------------------------------------------------------------------ */
/* Tool loop                                                            */
/* ------------------------------------------------------------------ */

function runTool(call: ToolCall): ToolStep {
  let args: { expression?: string; label?: string } = {};
  try {
    args = JSON.parse(call.function.arguments || "{}");
  } catch {
    return { label: "calculation", expression: call.function.arguments, error: "Arguments were not valid JSON." };
  }
  const expression = String(args.expression ?? "");
  const label = String(args.label ?? "calculation");
  if (call.function.name !== "calculate") return { label, expression, error: `Unknown tool ${call.function.name}` };
  try {
    return { label, expression, result: calculate(expression) };
  } catch (e) {
    return { label, expression, error: (e as Error).message };
  }
}

function cleanCsv(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\*\*|__|`|^#+\s*/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contextFor(facts: BillFacts[], cache?: Map<string, string>): string {
  return facts
    .map((f, i) => {
      const tag = facts.length > 1 ? `BILL ${String.fromCharCode(65 + i)}` : undefined;
      const key = `${f.id}|${tag ?? ""}`;
      const hit = cache?.get(key);
      if (hit) return hit;
      const ctx = buildBillContext(f, tag);
      cache?.set(key, ctx);
      return ctx;
    })
    .join("\n\n");
}

export async function answerQuestion(input: AnswerInput): Promise<AnswerResult> {
  const facts = Array.isArray(input.facts) ? input.facts : [input.facts];
  if (!facts.length) throw new AppError("bad_output", { detail: "No bill" });
  const metrics: Metric[] = facts.flatMap((f, i) =>
    computeMetrics(f).map((m) => (facts.length > 1 ? { ...m, name: `bill_${String.fromCharCode(65 + i)}.${m.name}` } : m)),
  );
  const metricsText = metricsToText(metrics);
  const context = contextFor(facts, input.contextCache);
  const model = input.client.answerModel || input.client.model;
  const usage: Usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 };
  const addUsage = (u: Usage) => {
    usage.promptTokens += u.promptTokens;
    usage.completionTokens += u.completionTokens;
    usage.costUsd = (usage.costUsd ?? 0) + (u.costUsd ?? 0);
  };

  const prior = (input.history ?? []).slice(-HISTORY_TURNS * 2);
  const userContent: ChatMessage["content"] = input.imageDataUrl
    ? [
        { type: "image_url", image_url: { url: input.imageDataUrl } },
        { type: "text", text: input.question },
      ]
    : input.question;

  const steps: ToolStep[] = [];

  const runLoop = async (tools: boolean, extraMessages: ChatMessage[] = []): Promise<string> => {
    const messages: ChatMessage[] = [
      { role: "system", content: answerSystemPrompt(input.mode, context, metricsText, { tools, multiBill: facts.length > 1 }) },
      ...prior.map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
      { role: "user", content: userContent },
      ...extraMessages,
    ];
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const force = round === MAX_TOOL_ROUNDS;
      if (force) messages.push({ role: "user", content: FORCE_FINAL_PROMPT });
      input.onStatus?.(round === 0 ? "thinking" : "writing");
      let streamed = false;
      const res = await chat(
        input.client,
        {
          model,
          messages,
          temperature: 0,
          max_tokens: input.mode === "csv" ? 700 : 1200,
          tools: tools ? [CALCULATE_TOOL] : undefined,
          tool_choice: tools ? (force ? "none" : "auto") : undefined,
        },
        {
          signal: input.signal,
          purpose: "answer",
          onToken: input.onToken
            ? (d) => {
                streamed = true;
                input.onToken!(d);
              }
            : undefined,
          onRetry: () => input.onReset?.(),
        },
      );
      addUsage(res.usage);
      if (tools && res.toolCalls.length && !force) {
        if (streamed) input.onReset?.();
        input.onStatus?.("calculating");
        messages.push({ role: "assistant", content: res.content || null, tool_calls: res.toolCalls });
        for (const call of res.toolCalls) {
          const step = runTool(call);
          steps.push(step);
          input.onStep?.(step);
          messages.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(step.error ? { error: step.error } : { result: step.result }),
          });
        }
        continue;
      }
      return res.content;
    }
    return "";
  };

  let usedTools = true;
  let text: string;
  try {
    text = await runLoop(true);
  } catch (e) {
    if (isAppError(e) && e.code === "tools_unsupported") {
      usedTools = false;
      input.onReset?.();
      text = await runLoop(false);
    } else throw e;
  }

  // Some models end a tool loop with an empty message: retry once in metrics-only mode.
  if (!text.trim()) {
    input.onReset?.();
    usedTools = false;
    text = await runLoop(false);
  }

  // Post-process: redaction + number audit (+ one revision)
  text = redact(text).trim();
  input.onStatus?.("checking");
  const priorText = prior.filter((m) => m.role === "user").map((m) => m.content).join(" ");
  let audit = auditNumbers(text, allowedNumbers(facts, metrics, steps, input.question, priorText));
  let revised = false;
  let stillUnsupported: string[] = [];
  if (audit.unsupported.length && text) {
    input.onStatus?.("revising");
    input.onReset?.();
    revised = true;
    try {
      const revisedText = redact(
        (
          await runLoop(usedTools, [
            { role: "assistant", content: text },
            { role: "user", content: REVISE_NUMBERS_PROMPT(audit.unsupported) },
          ])
        ).trim(),
      );
      if (revisedText) {
        const a2 = auditNumbers(revisedText, allowedNumbers(facts, metrics, steps, input.question, priorText));
        // keep whichever version has fewer unsupported numbers
        if (a2.unsupported.length <= audit.unsupported.length) {
          text = revisedText;
          stillUnsupported = a2.unsupported;
        } else {
          stillUnsupported = audit.unsupported;
          if (input.onToken) input.onToken(text);
        }
      } else if (input.onToken) input.onToken(text);
    } catch (e) {
      if (isAppError(e) && e.code === "aborted") throw e;
      stillUnsupported = audit.unsupported;
      if (input.onToken) input.onToken(text);
    }
  }
  audit = { checked: audit.checked, unsupported: audit.unsupported };

  if (input.mode === "csv") {
    text = cleanCsv(text);
    if (!text) text = CSV_FALLBACK_ANSWER;
  }
  if (!text) throw new AppError("bad_output", { detail: "Empty answer" });

  return {
    text,
    steps,
    sources: findSources(text, facts[0]),
    audit: { ...audit, revised, stillUnsupported },
    usedTools,
    usage,
    model,
  };
}
