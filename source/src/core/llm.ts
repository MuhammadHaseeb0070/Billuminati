/**
 * OpenRouter client (OpenAI-compatible chat completions).
 * Environment-agnostic: the caller supplies a Transport (browser direct, demo proxy, or Node).
 * Handles retries with backoff, timeouts, SSE streaming, tool-call accumulation and error mapping.
 */
import { AppError, toAppError } from "./errors";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/key";

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ContentPart[] | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  tools?: ToolDef[];
  tool_choice?: "auto" | "none" | "required";
  response_format?: Record<string, unknown>;
  stream?: boolean;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  costUsd?: number;
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  usage: Usage;
  model: string;
}

/** A transport sends an OpenAI-format body and returns the raw fetch Response. */
export type Transport = (body: Record<string, unknown>, signal: AbortSignal) => Promise<Response>;
export type TransportKind = "byok" | "demo" | "cli";

export interface LlmClient {
  transport: Transport;
  kind: TransportKind;
  /** Vision model for extraction. */
  model: string;
  /** Text model for answers; defaults to `model`. */
  answerModel?: string;
  timeoutMs?: number;
  /** Called on every completed request (token accounting, quota counters, logs). */
  onUsage?: (u: Usage & { model: string; purpose?: string }) => void;
}

export function directTransport(opts: { apiKey: string; appUrl?: string; fetchImpl?: typeof fetch }): Transport {
  const f = opts.fetchImpl ?? fetch;
  return (body, signal) =>
    f(OPENROUTER_URL, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": opts.appUrl ?? "https://billuminate.app",
        "X-Title": "Billuminate",
      },
      body: JSON.stringify(body),
    });
}

export function demoTransport(opts: { passcode: string; endpoint?: string; fetchImpl?: typeof fetch }): Transport {
  const f = opts.fetchImpl ?? fetch;
  return (body, signal) =>
    f(opts.endpoint ?? "/api/llm", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "x-demo-passcode": opts.passcode },
      body: JSON.stringify(body),
    });
}

/* ------------------------------------------------------------------ */
/* Error mapping                                                       */
/* ------------------------------------------------------------------ */

function parseRetryAfter(h: string | null): number | undefined {
  if (!h) return undefined;
  const n = Number(h);
  if (Number.isFinite(n)) return Math.max(0, n);
  const d = Date.parse(h);
  return Number.isFinite(d) ? Math.max(0, (d - Date.now()) / 1000) : undefined;
}

export function mapHttpError(status: number, bodyText: string, kind: TransportKind, retryAfterHeader?: string | null): AppError {
  let code: string | undefined;
  let msg = "";
  try {
    const j = JSON.parse(bodyText);
    code = j?.code ?? j?.error?.code;
    msg = String(j?.error?.message ?? j?.message ?? "");
    const raw = j?.error?.metadata?.raw;
    if (raw) msg += " " + (typeof raw === "string" ? raw : JSON.stringify(raw));
  } catch {
    msg = bodyText.slice(0, 500);
  }
  const lower = msg.toLowerCase();
  const retryAfter = parseRetryAfter(retryAfterHeader ?? null);

  if (code === "bad_passcode") return new AppError("bad_passcode", { status });
  if (code === "demo_disabled") return new AppError("demo_disabled", { status });
  if (code === "demo_rate_limited") return new AppError("rate_limited", { status, retryAfter });
  if (code === "payload_too_large" || status === 413)
    return new AppError("file_too_large", { status, message: "This image is too large to send. Try a smaller photo or screenshot." });

  if (status === 401 || status === 403) {
    if (lower.includes("moderation") || lower.includes("flagged")) return new AppError("model_error", { status, detail: msg });
    return new AppError(kind === "demo" ? "demo_disabled" : "bad_key", { status, detail: msg });
  }
  if (status === 402)
    return new AppError("no_credits", {
      status,
      message: kind === "demo" ? "Demo credits are used up. Use your own key." : undefined,
    });
  if (status === 429) return new AppError("rate_limited", { status, retryAfter });
  if (status === 400 || status === 404 || status === 422) {
    if (/image|vision|multimodal|modalit/.test(lower)) return new AppError("model_no_vision", { status, detail: msg });
    if (/\btool|function.?call/.test(lower)) return new AppError("tools_unsupported", { status, detail: msg });
    if (/response_format|json_schema|structured|json mode|json_object/.test(lower))
      return new AppError("format_unsupported", { status, detail: msg });
    if (/not a valid model|model.*(not found|does not exist|invalid)|invalid model/.test(lower))
      return new AppError("model_error", { status, detail: msg, message: "That model id wasn't found on OpenRouter. Check the model name." });
    return new AppError("model_error", { status, detail: msg });
  }
  if (status === 408) return new AppError("timeout", { status });
  return new AppError("model_error", { status, detail: msg });
}

const RETRYABLE = new Set(["rate_limited", "model_error", "timeout"]);
const BACKOFF_MS = [1000, 3000, 8000];

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AppError("aborted"));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new AppError("aborted"));
      },
      { once: true },
    );
  });
}

/* ------------------------------------------------------------------ */
/* Core request                                                        */
/* ------------------------------------------------------------------ */

export interface ChatOptions {
  signal?: AbortSignal;
  /** Streaming text callback. When set, the request is streamed (SSE). */
  onToken?: (delta: string) => void;
  /** Called before each retry with the wait in seconds. */
  onRetry?: (info: { attempt: number; waitS: number; error: AppError }) => void;
  purpose?: string;
  /** Override the client timeout for this call. */
  timeoutMs?: number;
}

export async function chat(client: LlmClient, req: ChatRequest, opts: ChatOptions = {}): Promise<ChatResult> {
  let lastErr: AppError | null = null;
  for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
    try {
      const res = await chatOnce(client, req, opts);
      client.onUsage?.({ ...res.usage, model: res.model, purpose: opts.purpose });
      return res;
    } catch (e) {
      const err = toAppError(e);
      if (opts.signal?.aborted) throw new AppError("aborted");
      lastErr = err;
      if (!RETRYABLE.has(err.code) || attempt === BACKOFF_MS.length) throw err;
      // Streams that already emitted tokens are not retried silently by callers that render them,
      // but the engine-level retry is still correct: callers reset their buffers in onRetry.
      const base = BACKOFF_MS[attempt];
      const jitter = Math.random() * 0.3 * base;
      const waitMs = Math.min(30_000, err.retryAfter !== undefined ? err.retryAfter * 1000 : base + jitter);
      opts.onRetry?.({ attempt: attempt + 1, waitS: Math.ceil(waitMs / 1000), error: err });
      await sleep(waitMs, opts.signal);
    }
  }
  throw lastErr ?? new AppError("model_error");
}

function combineSignals(user: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; timedOut: () => boolean; clear: () => void } {
  const ctrl = new AbortController();
  let timedOut = false;
  const t = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (user) {
    if (user.aborted) ctrl.abort();
    else user.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    timedOut: () => timedOut,
    clear: () => {
      clearTimeout(t);
      user?.removeEventListener("abort", onAbort);
    },
  };
}

async function chatOnce(client: LlmClient, req: ChatRequest, opts: ChatOptions): Promise<ChatResult> {
  const stream = Boolean(opts.onToken);
  const body: Record<string, unknown> = { ...req, stream, usage: { include: true } };
  if (body.tools === undefined) delete body.tools;
  if (body.response_format === undefined) delete body.response_format;
  if (body.tool_choice === undefined) delete body.tool_choice;

  const { signal, timedOut, clear } = combineSignals(opts.signal, opts.timeoutMs ?? client.timeoutMs ?? 90_000);
  try {
    let res: Response;
    try {
      res = await client.transport(body, signal);
    } catch (e) {
      if (timedOut()) throw new AppError("timeout");
      if (opts.signal?.aborted) throw new AppError("aborted");
      throw toAppError(e);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw mapHttpError(res.status, text, client.kind, res.headers.get("retry-after"));
    }
    try {
      return stream ? await readStream(res, req.model, opts.onToken!) : await readJson(res, req.model, client.kind);
    } catch (e) {
      if (timedOut()) throw new AppError("timeout");
      if (opts.signal?.aborted) throw new AppError("aborted");
      throw e;
    }
  } finally {
    clear();
  }
}

function usageFrom(u: unknown): Usage {
  const x = (u ?? {}) as Record<string, unknown>;
  return {
    promptTokens: Number(x.prompt_tokens ?? 0),
    completionTokens: Number(x.completion_tokens ?? 0),
    costUsd: typeof x.cost === "number" ? x.cost : undefined,
  };
}

function bodyError(j: Record<string, unknown>, kind: TransportKind): AppError | null {
  const err = j.error as { code?: number | string; message?: string } | undefined;
  if (!err) return null;
  const status = typeof err.code === "number" ? err.code : 500;
  return mapHttpError(status, JSON.stringify(j), kind);
}

async function readJson(res: Response, model: string, kind: TransportKind): Promise<ChatResult> {
  const text = await res.text();
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text.trim());
  } catch {
    throw new AppError("model_error", { detail: "Non-JSON response from the model service." });
  }
  const be = bodyError(j, kind);
  if (be) throw be;
  const choice = (j.choices as Record<string, unknown>[] | undefined)?.[0];
  if (!choice) throw new AppError("model_error", { detail: "Empty response (no choices)." });
  const ce = (choice as { error?: unknown }).error;
  if (ce) throw mapHttpError(500, JSON.stringify({ error: ce }), kind);
  const msg = (choice.message ?? {}) as { content?: unknown; tool_calls?: ToolCall[] };
  let content = "";
  if (typeof msg.content === "string") content = msg.content;
  else if (Array.isArray(msg.content))
    content = (msg.content as { text?: string }[]).map((p) => p.text ?? "").join("");
  return {
    content,
    toolCalls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
    finishReason: (choice.finish_reason as string) ?? null,
    usage: usageFrom(j.usage),
    model: (j.model as string) ?? model,
  };
}

async function readStream(res: Response, model: string, onToken: (d: string) => void): Promise<ChatResult> {
  if (!res.body) throw new AppError("model_error", { detail: "No response body to stream." });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let content = "";
  let finishReason: string | null = null;
  let usage: Usage = { promptTokens: 0, completionTokens: 0 };
  let resolvedModel = model;
  const calls = new Map<number, ToolCall>();

  const handle = (data: string) => {
    if (data === "[DONE]") return;
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(data);
    } catch {
      return;
    }
    if (j.error) {
      const e = j.error as { code?: number; message?: string };
      throw mapHttpError(typeof e.code === "number" ? e.code : 500, JSON.stringify(j), "byok");
    }
    if (j.model) resolvedModel = j.model as string;
    if (j.usage) usage = usageFrom(j.usage);
    const choice = (j.choices as Record<string, unknown>[] | undefined)?.[0];
    if (!choice) return;
    if (choice.finish_reason) finishReason = choice.finish_reason as string;
    const delta = (choice.delta ?? {}) as { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] };
    if (delta.content) {
      content += delta.content;
      onToken(delta.content);
    }
    for (const tc of delta.tool_calls ?? []) {
      const cur = calls.get(tc.index) ?? { id: "", type: "function" as const, function: { name: "", arguments: "" } };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.function.name += tc.function.name;
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments;
      calls.set(tc.index, cur);
    }
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line || line.startsWith(":")) continue; // SSE comments (e.g. ": OPENROUTER PROCESSING")
      if (line.startsWith("data:")) handle(line.slice(5).trim());
    }
  }
  const tail = buf.trim();
  if (tail.startsWith("data:")) handle(tail.slice(5).trim());

  return {
    content,
    toolCalls: [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([i, c]) => ({ ...c, id: c.id || `call_${i}` })),
    finishReason,
    usage,
    model: resolvedModel,
  };
}

/** Pull the first balanced JSON object out of free text (last-resort parser). */
export function extractFirstJsonObject(text: string): unknown | null {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** GET /api/v1/key — validates a key and returns remaining credit if OpenRouter reports it. */
export async function testOpenRouterKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; label?: string; limitRemaining?: number | null; usage?: number } | { ok: false; error: AppError }> {
  try {
    const res = await fetchImpl(OPENROUTER_KEY_URL, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!res.ok) return { ok: false, error: mapHttpError(res.status, await res.text().catch(() => ""), "byok") };
    const j = (await res.json()) as { data?: { label?: string; limit_remaining?: number | null; usage?: number } };
    return { ok: true, label: j.data?.label, limitRemaining: j.data?.limit_remaining ?? null, usage: j.data?.usage };
  } catch (e) {
    return { ok: false, error: toAppError(e) };
  }
}
