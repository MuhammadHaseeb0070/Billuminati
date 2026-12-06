# Billuminate

**Your bijli bill, finally makes sense.** Billuminate reads a Pakistani electricity bill (K-Electric, LESCO, IESCO) from a photo, extracts every figure into a fixed JSON schema, and answers questions about it in plain English. Every number in an answer comes from the bill or from a calculator.

Submission for the 10Pearls App Challenge 001 "Utility Bill Decoder".

- **Live app:** _add the Vercel URL here after deploying (section "Deploy")_
- **Screenshot:** _add `docs/screenshot.png` after the first real run_

---

## 1. Runtime

| | Version |
|---|---|
| Node.js | 22 LTS or newer (`engines: >=22`; developed on Node 24.13.1) |
| npm | 10 or newer (developed with npm 11.8.0) |

All dependencies are pinned to exact versions in `package.json`, and `package-lock.json` is committed. Always install with `npm ci`.

## 2. Setup

```bash
cd source
npm ci
cp .env.example .env.local
# then edit .env.local: set OPENROUTER_API_KEY and OPENROUTER_MODEL
```

`OPENROUTER_MODEL` must be an OpenRouter model id that accepts images. `OPENROUTER_ANSWER_MODEL` is optional (defaults to `OPENROUTER_MODEL`). The challenge's generic names `API_KEY` and `MODEL_NAME` are accepted as fallbacks.

Put the challenge data here (same layout as the participant pack):

```
source/data/train/bills/   5 training bills (also the in-app samples)
source/data/test/bills/    10 test bills
source/data/test/csv/      level1.csv and level2.csv templates
```

## 3. Run the app

```bash
npm run dev            # http://localhost:3000
npm run build && npm start   # production
```

`dev` and `build` first run `scripts/sync-assets.ts`, which copies the training bills (as WebP thumbnails) and the test set into `public/` so the app can offer **Try a sample** and **Use bundled test set**.

## 4. Generate the CSVs (official command)

```bash
cd source
npm run generate -- --bills ./data/test/bills --templates ./data/test/csv --out ../output
```

Output: `../output/level1.csv` (one row per template row, Level 1 JSON on one line), `../output/level2.csv` (every question answered), and `../output/run-report.json` (checks, timings, token usage, failures; no personal data).

| Flag | Default | Meaning |
|---|---|---|
| `--bills` | `./data/test/bills` | folder of .png / .jpg / .jpeg / .webp |
| `--templates` | `./data/test/csv` | folder containing `level1.csv` and `level2.csv` |
| `--out` | `../output` | where the CSVs go |
| `--concurrency` | `LLM_CONCURRENCY` (3) | simultaneous model calls |
| `--votes` | `EXTRACT_VOTES` (1) | extraction passes per bill, per-field majority |
| `--only` | | e.g. `--only KESC_0002,LESCO_0001` to debug |
| `--no-cache` | | ignore `source/.cache/` (results are cached so a rerun resumes for free) |

After writing, the CLI re-reads both files and asserts: row counts equal the templates, ids, questions and column order are unchanged, every JSON cell parses and passes the Level 1 schema, no empty cells. It exits non-zero if anything fails.

The same run is available in the browser at **`/batch`** (drop a folder, or "Use bundled test set"). It calls the same `runBatch()`.

Other scripts:

```bash
npm test                 # 103 unit tests (normaliser, validator, metrics, calculator, redaction, CSV, answer loop, golden KESC_0008)
npm run extract -- ./data/train/bills/KESC_0008.png   # print BillFacts for one bill
npm run ask -- ./data/train/bills/KESC_0008.png "How much of my bill is taxes?"
npm run eval             # live field-by-field report on the 5 training bills
npm run samples          # precompute the 5 samples into src/samples/index.json (commit it)
npm run export-prompts   # regenerate prompts/*.md from src/core/prompts
```

## 5. Two ways to use it: your own key, or the hosted demo

**The GitHub code holds no key.** Anyone who clones it runs it with their own OpenRouter key. The hosted demo (Vercel) keeps its own capped key on the server, so visitors can try the app without a key.

### A. Run it yourself (recommended for real use)

1. Create an OpenRouter key at openrouter.ai (add a few dollars of credit; set a credit limit on the key).
2. `cp .env.example .env.local` and set `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` and `NEXT_PUBLIC_DEFAULT_MODEL`. Or skip the file and paste the key into the app's **Connect** sheet (it stays in your browser and goes only to OpenRouter).
3. **Model.** The web app is fixed to `openai/gpt-6-luna` (a vision model, so it reads bills and answers questions). The Connect sheet asks only for your key; there is no model picker. To use another model in your own copy, change `DEFAULT_MODEL` in `src/lib/connection.tsx`. For the CLI, set `OPENROUTER_MODEL` (it must accept images; cheap, fast vision models are enough). The committed CSVs in `output/` were generated earlier with the models named in section 6.

### B. Try the hosted demo (limited)

Open the live URL, press **Connect**, choose **Demo access**. Requests go through `/api/llm`, which holds a separate OpenRouter key with a hard credit cap and one fixed model, so the key never reaches a browser. Limits: `NEXT_PUBLIC_DEMO_DAILY_BILLS` bills (default 5) and `NEXT_PUBLIC_DEMO_DAILY_QUESTIONS` questions (default 30) per browser per day, a soft per-IP hourly limit, 4000 output tokens per call, and the credit cap on the key (the real limit). When the budget is gone, the demo says so; use your own key (A).

**Samples** with precomputed results open with no key at all. Asking about them still needs a key or demo access.

### C. Owner setup for the demo (Vercel only, never in GitHub)

In Vercel, Project Settings, Environment Variables:

| Variable | Value |
|---|---|
| `OPENROUTER_API_KEY` | a dedicated demo key; set its credit limit in OpenRouter |
| `OPENROUTER_MODEL` | `openai/gpt-6-luna` |
| `DEMO_ALLOWED_MODELS` | `openai/gpt-6-luna` (visitors cannot pick others) |
| `DEMO_OPEN` | `true` for a demo anyone can use with no passcode, or leave unset and set `DEMO_PASSCODE` instead (a passcode wins if both are set) |

Never put the key in a `NEXT_PUBLIC_` variable or commit `.env.local`.

## 6. AI usage (matches the code)

- **Models and APIs used by the solution:** the OpenRouter API (`https://openrouter.ai/api/v1/chat/completions`), with the model ids from `.env.example` (`OPENROUTER_MODEL`, optional `OPENROUTER_ANSWER_MODEL`) or the model typed in the Connect sheet.
  The committed `output/` CSVs were generated with `OPENROUTER_MODEL=google/gemini-3.1-flash-lite` (extraction, vision) and `OPENROUTER_ANSWER_MODEL=deepseek/deepseek-v4.1-flash-1017` (answers, text + tool calling).
- **OCR libraries:** none.
- **Invoice / receipt extraction services:** none (no Azure prebuilt-invoice, Textract AnalyzeExpense, Mindee or similar).
- **Where AI is used in the app** (exactly three call sites, all in `src/core`):
  1. `extract.ts`: bill image → printed strings (vision model, JSON schema). Plus one repair call if the JSON fails validation, and one targeted re-read if check C1, C2 or C5 fails.
  2. `answer.ts`: question → answer (text model with a `calculate()` tool), plus at most one revision if the number audit finds an unsupported number.
  3. `explain.ts`: plain-language explanation of one bill line (English or Urdu).
  Nothing else uses AI. Normalising, checks, metrics, maths, redaction, CSV, comparison and every chart are deterministic code.
- **Prompts:** readable copies in [`prompts/`](prompts/README.md), generated from `src/core/prompts/*.ts`.
- **AI coding tools used to build it:** Claude Code (Claude Opus 5.5) for implementation; an AI chat assistant for writing the build spec (see `trajectory/`).

## 7. Design decisions

- **The model reads; code normalises.** The vision model only copies what is printed, as strings. `normalize.ts` turns them into the exact Level 1 values: `38,209CR` → `-38209`, `(500)` → `-500`, day-first dates, zero lines dropped, subsidies negative, max late amount. All of it is unit-tested.
- **Cross-checks without auto-correction.** Eight arithmetic checks (units vs readings × MF, lines vs subtotals, charges + taxes = bill, bill + arrears = payable, late ≥ on-time, date order, month vs reading date) raise flags and never change a value. If C1, C2 or C5 fails, the suspect fields are read once more, and the new reading is accepted only if it makes that check pass.
- **Calculator tool and number audit.** Answers get precomputed metrics (with formulas) and a sandboxed `calculate()` tool (mathjs, whitelisted operators only). Afterwards code extracts every number in the answer and checks it against the bill, the metrics and the tool results. Anything unsupported triggers one rewrite.
- **Transcript instead of re-sending the image.** Answers see the Level 1 JSON, the labels, history, checks, null reasons and a PII-free transcript. That is cheaper and faster than re-sending the image. `ANSWER_WITH_IMAGE=true` re-attaches the image for the CSV run.
- **BYOK + capped demo proxy.** The owner's key never reaches a browser: it lives in a Vercel env var behind `/api/llm` (passcode, forced model, token clamp, 4 MB body cap, soft per-IP limit). The hard guarantee is the credit limit on the dedicated demo key.
- **Caching.** Extractions are cached per image SHA-256 (IndexedDB in the browser, `source/.cache/` for the CLI), so reopening or rerunning never pays twice.
- **Privacy in three layers:** the extraction prompt forbids personal identifiers; `redact.ts` scrubs every output; logs never contain bill content.
- The full log of decisions and fixes is in [`trajectory/decisions.md`](trajectory/decisions.md).

## 8. Known limitations

- Handwritten, heavily blurred or folded bills read poorly; the app says so when most key fields are empty.
- Multi-page bills: only the uploaded page is read.
- History tables partly hidden by redaction boxes give partial history (hidden cells are null, never guessed).
- The per-IP limit on the demo proxy is best-effort, because serverless memory is per instance. The credit cap is the real protection.
- Accuracy depends on the chosen model; a strong vision model with JSON-schema support works best.
- HEIC photos (iPhone default) must be exported as JPG first.

## 9. Exact dependency versions

| Package | Version | |
|---|---|---|
| next | 16.5.0 | dependency |
| react / react-dom | 19.3.1 | dependency |
| zod | 4.6.7 | dependency |
| motion | 15.0.1 | dependency |
| mathjs | 15.3.0 | dependency |
| papaparse | 5.7.1 | dependency |
| recharts | 3.11.3 | dependency |
| react-markdown | 10.1.0 | dependency |
| remark-gfm | 4.0.1 | dependency |
| lucide-react | 1.87.0 | dependency |
| idb-keyval | 6.3.0 | dependency |
| jszip | 3.10.2 | dependency |
| dotenv | 18.0.10 | dependency |
| tailwindcss / @tailwindcss/turbopack | 4.3.3 | dev |
| typescript | 5.9.3 | dev |
| tsx | 4.23.15 | dev |
| vitest | 5.1.2 | dev |
| sharp | 0.35.6 | dev (CLI image prep, asset thumbnails) |
| @types/node | 22.20.7 | dev |
| @types/react | 19.3.3 | dev |
| @types/react-dom | 19.3.0 | dev |
| @types/papaparse | 5.5.2 | dev |

The full tree is locked in `package-lock.json`.

## 10. Project structure

```
/                         repo root = submission folder
├── README.md             pointer to this file + live link
├── output/               level1.csv, level2.csv, run-report.json (generated by npm run generate)
├── demo/                 demo.mp4 (≤ 3 min)
└── source/
    ├── README.md         this file
    ├── .env.example      every env var, placeholder values
    ├── data/             train/bills, test/bills, test/csv
    ├── trajectory/       coding-agent prompts, decisions log, chat-history/ (incl. the build spec)
    ├── prompts/          readable copies of every AI API prompt (generated)
    ├── scripts/          generate.ts (CLI), extract-one, ask, eval, samples, export-prompts, sync-assets
    ├── src/
    │   ├── core/         pure TypeScript, no React/DOM/fs/env: runs in browser and Node
    │   │   ├── schema.ts       zod schemas: RawExtraction, Level1, BillFacts (+ strict JSON Schema)
    │   │   ├── prompts/        extract, reread, answer, explain
    │   │   ├── llm.ts          OpenRouter client: transports, SSE, retries, error mapping
    │   │   ├── extract.ts      image → BillFacts (format fallbacks, repair, re-read, voting)
    │   │   ├── normalize.ts    amounts, signs, dates, enums
    │   │   ├── validate.ts     cross-checks C1–C8
    │   │   ├── metrics.ts      precomputed numbers with formulas
    │   │   ├── calculator.ts   sandboxed mathjs
    │   │   ├── answer.ts       tool loop, number audit, sources
    │   │   ├── context.ts      bill context block for answers
    │   │   ├── explain.ts      line-item explainer
    │   │   ├── redact.ts       PII guard
    │   │   ├── csv.ts          templates → level1/level2 + validation
    │   │   └── batch.ts        folder runner with concurrency + progress
    │   ├── app/          /, /bill?id=…, /compare, /batch, /api/llm
    │   ├── components/   UI
    │   ├── lib/          browser-only: image prep, IndexedDB, connection/key store
    │   └── samples/      precomputed sample results (npm run samples)
    └── tests/            vitest
```

## Deploy (Vercel)

1. Push the repo to GitHub (public), default branch `main`.
2. Import into Vercel. Root Directory: `source`. Framework: Next.js. Node 22.
3. Env vars: `OPENROUTER_API_KEY` (a **dedicated demo key with a credit limit**, e.g. USD 5), `OPENROUTER_MODEL`, `DEMO_OPEN` (or `DEMO_PASSCODE`), `DEMO_ALLOWED_MODELS`, `NEXT_PUBLIC_DEFAULT_MODEL`, `NEXT_PUBLIC_APP_URL` (the Vercel URL), `NEXT_PUBLIC_REPO_URL`, limits.
4. Deploy, then test: a sample bill (no key), your own key, the demo passcode, a wrong passcode, a non-bill image.
5. Put the live URL at the top of this file and in the root README.
