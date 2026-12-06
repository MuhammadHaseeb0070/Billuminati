/** Node-only helpers for the CLI scripts: env, OpenRouter client, image prep (sharp), file cache. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { directTransport, type LlmClient } from "../../src/core/llm";
import type { BatchCache } from "../../src/core/batch";
import type { BillFacts } from "../../src/core/schema";

export const ROOT = path.resolve(__dirname, "..", "..");

export function loadEnv(): void {
  for (const f of [".env.local", ".env"]) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p)) dotenv.config({ path: p, quiet: true });
  }
}

export interface CliConfig {
  apiKey: string;
  model: string;
  answerModel: string;
  timeoutMs: number;
  concurrency: number;
  votes: number;
  answerWithImage: boolean;
  appUrl: string;
}

export function readConfig(): CliConfig {
  loadEnv();
  const e = process.env;
  const apiKey = (e.OPENROUTER_API_KEY || e.API_KEY || "").trim();
  const model = (e.OPENROUTER_MODEL || e.MODEL_NAME || "").trim();
  const missing: string[] = [];
  if (!apiKey || apiKey.startsWith("your-")) missing.push("OPENROUTER_API_KEY");
  if (!model || model.startsWith("your-")) missing.push("OPENROUTER_MODEL");
  if (missing.length) {
    console.error(
      `\nMissing ${missing.join(" and ")}.\nCopy .env.example to .env.local in the source/ folder and fill ${missing.join(" and ")}.\n  cp .env.example .env.local\n`,
    );
    process.exit(2);
  }
  return {
    apiKey,
    model,
    answerModel: (e.OPENROUTER_ANSWER_MODEL || "").trim() || model,
    timeoutMs: Number(e.LLM_TIMEOUT_MS) || 90_000,
    concurrency: Number(e.LLM_CONCURRENCY) || 3,
    votes: Number(e.EXTRACT_VOTES) || 1,
    answerWithImage: /^(1|true|yes)$/i.test(e.ANSWER_WITH_IMAGE ?? ""),
    appUrl: e.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  };
}

export function makeClient(c: CliConfig): LlmClient {
  return {
    kind: "cli",
    transport: directTransport({ apiKey: c.apiKey, appUrl: c.appUrl }),
    model: c.model,
    answerModel: c.answerModel,
    timeoutMs: c.timeoutMs,
  };
}

export const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

export function listImages(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => IMAGE_EXT.test(f)).sort();
}

/** EXIF-rotate, downscale to long side <= 2000 px, JPEG q90. No crop/threshold/recolour. */
export async function prepareImage(file: string): Promise<{ dataUrl: string; hash: string; bytes: number }> {
  const sharp = (await import("sharp")).default;
  const buf = fs.readFileSync(file);
  const hash = crypto.createHash("sha256").update(buf).digest("hex");
  const out = await sharp(buf).rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return { dataUrl: `data:image/jpeg;base64,${out.toString("base64")}`, hash, bytes: out.length };
}

/** Resumable on-disk cache in source/.cache (git-ignored). */
export function fileCache(dir = path.join(ROOT, ".cache")): BatchCache {
  const sub = (k: string) => path.join(dir, k);
  const name = (key: string) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 32) + ".json";
  fs.mkdirSync(sub("facts"), { recursive: true });
  fs.mkdirSync(sub("answers"), { recursive: true });
  const read = <T>(p: string): T | undefined => {
    try {
      return JSON.parse(fs.readFileSync(p, "utf8")) as T;
    } catch {
      return undefined;
    }
  };
  return {
    getFacts: async (k) => read<BillFacts>(path.join(sub("facts"), name(k))),
    setFacts: async (k, f) => fs.writeFileSync(path.join(sub("facts"), name(k)), JSON.stringify(f, null, 2)),
    getAnswer: async (k) => read<{ a: string }>(path.join(sub("answers"), name(k)))?.a,
    setAnswer: async (k, a) => fs.writeFileSync(path.join(sub("answers"), name(k)), JSON.stringify({ k, a })),
  };
}

export const noCache: BatchCache = {
  getFacts: async () => undefined,
  setFacts: async () => {},
  getAnswer: async () => undefined,
  setAnswer: async () => {},
};

export type Args = Record<string, string | boolean> & { _: string[] };

export function parseArgs(argv: string[]): Args {
  const out = { _: [] as string[] } as Args;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const [k, v] = a.slice(2).split("=");
    if (v !== undefined) out[k] = v;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
    else out[k] = true;
  }
  return out;
}

export const positional = (args: Args): string[] => args._;
