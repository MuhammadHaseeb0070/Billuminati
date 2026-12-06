/**
 * Demo proxy (spec 3.2): the only server code. Forwards an OpenAI-format chat request to
 * OpenRouter with the owner's capped key, so the key never reaches a browser.
 */
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const MAX_BODY = 4 * 1024 * 1024; // Vercel caps function bodies at ~4.5 MB
const MAX_TOKENS = 4000;

const env = () => {
  const e = process.env;
  return {
    passcode: (e.DEMO_PASSCODE ?? "").trim(),
    // Open demo: no passcode, anyone with the link can try the app. The credit cap on the key is the hard limit.
    open: (e.DEMO_OPEN ?? "").trim().toLowerCase() === "true",
    key: (e.OPENROUTER_API_KEY || e.API_KEY || "").trim(),
    models: (e.DEMO_ALLOWED_MODELS || e.OPENROUTER_MODEL || e.MODEL_NAME || "openai/gpt-6-luna")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    perHour: Number(e.DEMO_MAX_REQUESTS_PER_IP_PER_HOUR) || 40,
    appUrl: e.NEXT_PUBLIC_APP_URL || "https://billuminate.vercel.app",
  };
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

/*
 * Best-effort per-IP token bucket. Serverless memory is per-instance and resets on cold starts,
 * so this is a SOFT limit. The hard guarantee is the credit cap on the demo OpenRouter key.
 */
const buckets = new Map<string, { tokens: number; updated: number }>();
function take(ip: string, perHour: number): { ok: true } | { ok: false; retryAfter: number } {
  const now = Date.now();
  const refillPerMs = perHour / 3_600_000;
  const b = buckets.get(ip) ?? { tokens: perHour, updated: now };
  b.tokens = Math.min(perHour, b.tokens + (now - b.updated) * refillPerMs);
  b.updated = now;
  if (b.tokens < 1) {
    buckets.set(ip, b);
    return { ok: false, retryAfter: Math.ceil((1 - b.tokens) / refillPerMs / 1000) };
  }
  b.tokens -= 1;
  buckets.set(ip, b);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.updated > 3_600_000) buckets.delete(k);
  return { ok: true };
}

function passcodeOk(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    timingSafeEqual(b, b); // keep timing similar
    return false;
  }
  return timingSafeEqual(a, b);
}

/** GET: tells the UI whether to show the Demo tab. Reveals nothing else. */
export async function GET() {
  const c = env();
  // `missing` names what is not set (never values), so a wrong deployment is easy to diagnose.
  const missing = [!c.key && "OPENROUTER_API_KEY", !(c.passcode || c.open) && "DEMO_OPEN (true) or DEMO_PASSCODE", !c.models.length && "OPENROUTER_MODEL"].filter(Boolean);
  return json(200, { enabled: missing.length === 0, open: c.open && !c.passcode, missing });
}

export async function POST(req: Request) {
  const t0 = Date.now();
  const c = env();
  if (!(c.passcode || c.open) || !c.key || !c.models.length) return json(503, { code: "demo_disabled" });

  // A passcode, when set, always wins over DEMO_OPEN.
  if (c.passcode && !passcodeOk(req.headers.get("x-demo-passcode") ?? "", c.passcode)) return json(401, { code: "bad_passcode" });

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) return json(413, { code: "payload_too_large" });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(413, { code: "payload_too_large" });

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { code: "bad_request" });
  }

  // Passcode check without spending anything (used by the Connect sheet).
  if (body.check === true) return json(200, { ok: true, models: c.models.length });

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const t = take(ip, c.perHour);
  if (!t.ok) return json(429, { code: "demo_rate_limited", retryAfter: t.retryAfter }, { "retry-after": String(t.retryAfter) });

  // Force an allowed model, clamp tokens, strip routing/plugins.
  const model = typeof body.model === "string" && c.models.includes(body.model) ? body.model : c.models[0];
  const forwarded: Record<string, unknown> = { ...body, model };
  delete forwarded.provider;
  delete forwarded.plugins;
  delete forwarded.models;
  delete forwarded.route;
  delete forwarded.transforms;
  forwarded.max_tokens = Math.min(Number(body.max_tokens) || MAX_TOKENS, MAX_TOKENS);

  let upstream: Response;
  try {
    upstream = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${c.key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": c.appUrl,
        "X-Title": "Billuminate",
      },
      body: JSON.stringify(forwarded),
      signal: req.signal,
    });
  } catch {
    console.log(JSON.stringify({ route: "/api/llm", status: 502, model, ms: Date.now() - t0 }));
    return json(502, { error: { code: 502, message: "Upstream unreachable" } });
  }

  // Never log bodies (they contain bill images). Status, model, duration only.
  console.log(JSON.stringify({ route: "/api/llm", status: upstream.status, model, stream: Boolean(body.stream), ms: Date.now() - t0 }));

  const headers: Record<string, string> = {
    "content-type": upstream.headers.get("content-type") ?? "application/json",
    "cache-control": "no-store",
  };
  const ra = upstream.headers.get("retry-after");
  if (ra) headers["retry-after"] = ra;
  return new Response(upstream.body, { status: upstream.status, headers });
}
