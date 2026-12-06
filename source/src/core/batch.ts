/**
 * Run a folder of bills: extraction + all questions, with a shared concurrency limit,
 * progress callbacks, resumable caching and a PII-free run report.
 * Used by the CLI (scripts/generate.ts) and the in-app /batch screen. Only file I/O differs.
 */
import { answerQuestion, CSV_FALLBACK_ANSWER } from "./answer";
import { answerKey, fillLevel1, fillLevel2, level1Columns, level2Columns, matchImage, type CsvTable, writeCsv, validateOutputs } from "./csv";
import { AppError, isAppError, toAppError } from "./errors";
import { extractBill, EXTRACT_VERSION } from "./extract";
import type { LlmClient } from "./llm";
import { emptyLevel1, type BillFacts, type Level1 } from "./schema";
import { checkSummary } from "./validate";

export const IMAGE_NOT_FOUND_ANSWER = "The bill image for this question was not found, so it can't be answered from the bill.";
export const NOT_A_BILL_ANSWER = "This image doesn't look like an electricity bill, so the question can't be answered from it.";

export interface BatchImage {
  fileName: string;
  /** Prepared JPEG data URL + SHA-256 of the original bytes. */
  load: () => Promise<{ dataUrl: string; hash: string }>;
}

export interface BatchCache {
  getFacts(key: string): Promise<BillFacts | undefined>;
  setFacts(key: string, f: BillFacts): Promise<void>;
  getAnswer(key: string): Promise<string | undefined>;
  setAnswer(key: string, a: string): Promise<void>;
}

export type BillStatus =
  | { state: "queued" }
  | { state: "reading" }
  | { state: "checking" }
  | { state: "answering"; done: number; total: number }
  | { state: "done"; checks: string; answers: number }
  | { state: "error"; message: string; code: string }
  | { state: "missing" };

export interface BatchProgress {
  billId: string;
  status: BillStatus;
  facts?: BillFacts;
}

export interface BatchOptions {
  images: BatchImage[];
  level1Template: CsvTable;
  level2Template: CsvTable;
  client: LlmClient;
  concurrency?: number;
  votes?: number;
  answerWithImage?: boolean;
  cache?: BatchCache;
  signal?: AbortSignal;
  only?: string[];
  onProgress?: (p: BatchProgress) => void;
  onLog?: (line: string) => void;
}

export interface BillReport {
  billId: string;
  fileName: string | null;
  status: "ok" | "missing_image" | "not_a_bill" | "extract_failed";
  checks?: { passed: number; failed: number; applicable: number; failedIds: string[] };
  reread?: BillFacts["reread"];
  answers: { total: number; ok: number; fallback: number; revised: number; unsupported: number };
  extractMs?: number;
  answerMs?: number;
  error?: string;
  cached?: boolean;
}

export interface BatchResult {
  level1Csv: string;
  level2Csv: string;
  facts: Map<string, BillFacts | null>;
  report: {
    startedAt: string;
    finishedAt: string;
    model: string;
    answerModel: string;
    votes: number;
    bills: BillReport[];
    usage: { promptTokens: number; completionTokens: number; costUsd: number; calls: number };
    validation: { level1Rows: number; level2Rows: number } | { error: string };
  };
}

/** Simple counting semaphore shared by every LLM job in the run. */
export class Semaphore {
  private queue: (() => void)[] = [];
  private active = 0;
  constructor(private readonly max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

export async function runBatch(o: BatchOptions): Promise<BatchResult> {
  const startedAt = new Date().toISOString();
  const sem = new Semaphore(Math.max(1, o.concurrency ?? 3));
  const votes = o.votes ?? 1;
  const usage = { promptTokens: 0, completionTokens: 0, costUsd: 0, calls: 0 };
  const client: LlmClient = {
    ...o.client,
    onUsage: (u) => {
      usage.promptTokens += u.promptTokens;
      usage.completionTokens += u.completionTokens;
      usage.costUsd += u.costUsd ?? 0;
      usage.calls++;
      o.client.onUsage?.(u);
    },
  };
  const answerModel = client.answerModel || client.model;
  const l2c = level2Columns(o.level2Template.fields);
  const { id: l1IdCol } = level1Columns(o.level1Template.fields);

  // Bill ids in template order (level1 first, then any extra ids that only appear in level2)
  const billIds = [...new Set([...o.level1Template.rows.map((r) => r[l1IdCol]), ...o.level2Template.rows.map((r) => r[l2c.id])])].filter(
    (id) => !o.only?.length || o.only.includes(id),
  );
  const fileNames = o.images.map((i) => i.fileName);

  const level1 = new Map<string, Level1 | null>();
  const factsMap = new Map<string, BillFacts | null>();
  const answers = new Map<string, string>();
  const reports: BillReport[] = [];
  const emit = (billId: string, status: BillStatus, facts?: BillFacts) => o.onProgress?.({ billId, status, facts });

  billIds.forEach((id) => emit(id, { state: "queued" }));

  const processBill = async (billId: string): Promise<void> => {
    const questions = o.level2Template.rows.filter((r) => r[l2c.id] === billId);
    const fileName = matchImage(billId, fileNames);
    const rep: BillReport = { billId, fileName, status: "ok", answers: { total: questions.length, ok: 0, fallback: 0, revised: 0, unsupported: 0 } };
    reports.push(rep);

    if (!fileName) {
      rep.status = "missing_image";
      level1.set(billId, emptyLevel1());
      factsMap.set(billId, null);
      questions.forEach((q) => answers.set(answerKey(billId, q, l2c.qid, l2c.question), IMAGE_NOT_FOUND_ANSWER));
      o.onLog?.(`warning: no image found for ${billId}`);
      emit(billId, { state: "missing" });
      return;
    }

    const img = o.images.find((i) => i.fileName === fileName)!;
    let facts: BillFacts | null = null;
    let dataUrl: string | null = null;
    const t0 = Date.now();
    try {
      if (o.signal?.aborted) throw new AppError("aborted");
      const loaded = await img.load();
      dataUrl = loaded.dataUrl;
      const cacheKey = `${loaded.hash}|${client.model}|v${votes}|${EXTRACT_VERSION}`;
      const cached = await o.cache?.getFacts(cacheKey);
      if (cached) {
        facts = { ...cached, fileName };
        rep.cached = true;
      } else {
        emit(billId, { state: "reading" });
        facts = await sem.run(() =>
          extractBill({
            imageDataUrl: loaded.dataUrl,
            imageHash: loaded.hash,
            fileName,
            client,
            votes,
            signal: o.signal,
            onStage: (s) => (s === "checking" ? emit(billId, { state: "checking" }) : undefined),
          }),
        );
        await o.cache?.setFacts(cacheKey, facts);
      }
      rep.extractMs = Date.now() - t0;
      const cs = checkSummary(facts.checks);
      rep.checks = { ...cs, failedIds: facts.checks.filter((c) => c.status === "fail").map((c) => c.id) };
      rep.reread = facts.reread;
      level1.set(billId, facts.isElectricityBill ? facts.level1 : emptyLevel1());
      factsMap.set(billId, facts);
    } catch (e) {
      const err = toAppError(e);
      if (err.code === "aborted") throw err;
      rep.status = "extract_failed";
      rep.error = `${err.code}: ${err.message}`;
      level1.set(billId, emptyLevel1());
      factsMap.set(billId, null);
      questions.forEach((q) => answers.set(answerKey(billId, q, l2c.qid, l2c.question), CSV_FALLBACK_ANSWER));
      rep.answers.fallback = questions.length;
      o.onLog?.(`error: ${billId} extraction failed (${err.code}): ${err.message}`);
      emit(billId, { state: "error", message: err.message, code: err.code });
      if (["bad_key", "no_credits", "bad_passcode", "demo_disabled", "model_no_vision", "demo_quota"].includes(err.code)) throw err;
      return;
    }

    if (!facts.isElectricityBill) {
      rep.status = "not_a_bill";
      questions.forEach((q) => answers.set(answerKey(billId, q, l2c.qid, l2c.question), NOT_A_BILL_ANSWER));
      emit(billId, { state: "done", checks: "not a bill", answers: 0 }, facts);
      return;
    }

    // Answers: all questions for this bill share the global semaphore.
    const t1 = Date.now();
    let done = 0;
    emit(billId, { state: "answering", done, total: questions.length }, facts);
    const contextCache = new Map<string, string>();
    await Promise.all(
      questions.map(async (q) => {
        const key = answerKey(billId, q, l2c.qid, l2c.question);
        const question = q[l2c.question];
        const aCacheKey = `${facts!.imageHash}|${client.model}|v${votes}|${answerModel}|${o.answerWithImage ? "img" : "txt"}|${question}`;
        let text = await o.cache?.getAnswer(aCacheKey);
        if (text === CSV_FALLBACK_ANSWER) text = undefined; // never reuse a failed answer
        if (!text) {
          try {
            const res = await sem.run(() =>
              answerQuestion({
                facts: facts!,
                question,
                mode: "csv",
                client,
                signal: o.signal,
                imageDataUrl: o.answerWithImage ? dataUrl ?? undefined : undefined,
                contextCache,
              }),
            );
            text = res.text;
            if (res.audit.revised) rep.answers.revised++;
            if (res.audit.stillUnsupported.length) {
              rep.answers.unsupported++;
              o.onLog?.(`audit: ${billId} ${q[l2c.qid ?? l2c.question]} unsupported numbers after revision: ${res.audit.stillUnsupported.join(", ")}`);
            }
            if (text !== CSV_FALLBACK_ANSWER) await o.cache?.setAnswer(aCacheKey, text);
          } catch (e) {
            const err = toAppError(e);
            if (err.code === "aborted") throw err;
            o.onLog?.(`error: ${billId} answer failed (${err.code}): ${err.message}`);
            text = CSV_FALLBACK_ANSWER;
            rep.answers.fallback++;
            if (["bad_key", "no_credits", "bad_passcode", "demo_disabled", "demo_quota"].includes(err.code)) throw err;
          }
        }
        if (text !== CSV_FALLBACK_ANSWER) rep.answers.ok++;
        answers.set(key, text);
        done++;
        emit(billId, { state: "answering", done, total: questions.length }, facts!);
      }),
    );
    rep.answerMs = Date.now() - t1;
    emit(billId, { state: "done", checks: `${rep.checks!.passed}/${rep.checks!.applicable}`, answers: questions.length }, facts);
  };

  // Bills run in parallel; the semaphore keeps total in-flight LLM calls at `concurrency`.
  const results = await Promise.allSettled(billIds.map((id) => processBill(id)));
  const fatal = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (fatal) {
    const err = toAppError(fatal.reason);
    if (isAppError(err)) throw err;
  }

  const l1 = fillLevel1(o.level1Template, level1);
  const l2 = fillLevel2(o.level2Template, answers, CSV_FALLBACK_ANSWER);
  const level1Csv = writeCsv(l1);
  const level2Csv = writeCsv(l2);
  let validation: BatchResult["report"]["validation"];
  try {
    validation = validateOutputs(o.level1Template, level1Csv, o.level2Template, level2Csv);
  } catch (e) {
    validation = { error: (e as Error).message };
  }

  reports.sort((a, b) => billIds.indexOf(a.billId) - billIds.indexOf(b.billId));
  return {
    level1Csv,
    level2Csv,
    facts: factsMap,
    report: {
      startedAt,
      finishedAt: new Date().toISOString(),
      model: client.model,
      answerModel,
      votes,
      bills: reports,
      usage: { ...usage, costUsd: Math.round(usage.costUsd * 10000) / 10000 },
      validation,
    },
  };
}
