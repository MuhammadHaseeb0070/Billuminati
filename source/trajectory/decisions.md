# Decisions log

Running log of design decisions and fixes (what, why, when). Newest last.

## 2026-12-04

- **Stack versions.** Next.js 16.5.0 (App Router, Turbopack), React 19.3.1, Tailwind 4.3, zod 4.6, motion 15, mathjs 15.3, recharts 3.11, vitest 5.1, tsx 4.23; all installed with `--save-exact`, `package-lock.json` committed. Node `>=22` (built and tested on Node 24.13; Vercel runs Node 22).
- **`cacheComponents` turned off.** The create-next-app template enables it; the app is client-side apart from one route handler, and Activity-based route preservation would keep extraction effects alive on hidden routes. Simpler is safer here.
- **Model reads, code normalises.** The vision model returns printed strings (`RawExtraction`); `normalize.ts` decides numbers, signs, dates, enums. The main accuracy lever.
- **Hand-written strict JSON Schema** for `response_format: json_schema` (instead of generating it from zod) so it stays inside the strict subset all providers accept. Fallback chain: json_schema → json_object → plain text + first-JSON-object parse; the mode that worked is remembered per model.
- **Lenient zod for model output.** Unknown charge/tax types become `other` / `other_tax` instead of failing the whole bill; numbers sent as JSON numbers are coerced to strings before parsing (`coerceRaw`). Level 1 output is strict.
- **Re-read never uses the full schema.** The targeted re-read asks for only the suspect keys, so it uses json_object (a strict full schema would force the model to re-emit everything).
- **Re-read acceptance is per check.** A re-read value group (C1, C2 or C5 fields) is accepted only if it parses AND makes that check pass. Never arithmetic correction.
- **Null arrears treated as 0 in C5** (blank arrears = nothing carried forward).
- **C8 distance** = days from the reading date to the nearest day of the bill month (≤ 45 passes).
- **Voting** (`EXTRACT_VOTES`, CLI): per-field majority over Level 1 keys; ties go to the candidate passing more checks; charge/tax labels travel with the charges/taxes value that won. Re-read is skipped when voting (the vote already plays that role).
- **Calculator** is built from mathjs factory functions (only parse/evaluate + the whitelisted operators/functions are in the instance) AND a node-type whitelist walk; anything else (symbols, assignment, function definitions, strings, matrices, `mod`, comparisons) is rejected.
- **Number audit tolerance:** a number in an answer is supported if it equals a supported value, or equals it rounded or truncated to the answer's own decimals. Small integers 0–12, 100 and 1000 are always allowed; date parts of bill dates are allowed. One revision call; the version with fewer unsupported numbers is kept.
- **"Last 8 turns"** = last 8 user/assistant exchanges (16 messages).
- **Sources (chips)** are found deterministically: a line is cited if its amount or printed label appears in the answer; scalar fields by value or keyword; history months by name.
- **PII redaction** runs on labels, other_printed, history labels, transcript, notes, answers and explanations: CNIC, 2-5-7 reference numbers, Pakistani mobiles, any 10+ digit run, emails, and values after PII labels (name, address, consumer/account/reference/meter no…). Labels like "Tariff name" are excluded.
- **Demo proxy `GET /api/llm`** returns only `{enabled}` so the UI can hide the Demo tab, and `POST {check:true}` validates a passcode without spending credits. Everything else follows spec 3.2. Token usage is not logged for streamed responses (body is piped through untouched); status, model, duration are.
- **Colour tokens:** `--ink-3` darkened to `#6F747D` (light) and lightened to `#8B9099` (dark) because the spec values (#80858E / #7D828B) fall below 4.5:1 for 13–15 px captions on `--bg` / `--surface`. Spec 7.2 asks for AA on every pair; AA wins.
- **Dark-mode highlight** uses the same solid volt as light mode with ink text (a translucent volt read as muddy olive on the dark surface).
- **Chart palette check** (dataviz validator): ink vs volt separate by ΔE 63 (light) / 17 (dark) under all CVD types. Volt is 1.6:1 against white, so every volt mark carries a visible label (stacked-bar legend with % and PKR; current-month value on the history bar) and the chart has a table view.
- **History chart** appends the current bill month from the bill if the printed history table doesn't include it (marked "this bill"), so the volt "this month" bar always exists.
- **Theme toggle** moves into the overflow menu below 640 px so the header fits 375 px.
- **Compare on phones** uses the same 4-column table, horizontally scrollable, instead of a swipe toggle: the delta column is the point of the screen and a swipe would hide it.
- **Meter number** counts up (tabular figures) instead of per-digit rolling; per-digit remounts flickered mid-animation in review.
- **Fix:** `useBill` crashed with "Cannot access 'j' before initialization" because `extractBill` calls `onStage("reading")` synchronously; the job object is now created before the promise. Found by an end-to-end browser test with a mocked OpenRouter response.
- **Golden test KESC_0008** runs on a fixture built from the participant-guide values (authoritative fields only, everything else null) until a recorded model output replaces it (`npm run eval -- --only KESC_0008`, then copy the raw output).
- **Samples:** `src/samples/index.json` is generated by `npm run samples` (needs a key once); until then the sample strip opens training bills like uploads.

## 2026-12-04 (after the challenge data arrived: train.zip, test.zip)

- Extracted to `data/train/bills` (5), `data/test/bills` (10), `data/test/csv` (level1 = `bill_id,json`; level2 = `bill_id,question_id,question,answer`, 12 questions × 10 bills = 120 rows).
- **The 12 questions shaped the metrics.** Added: last-3-month trend, summer (Jun–Aug) vs winter (Dec–Feb) averages and totals with the months used, next month's same-month-last-year units (forecast, labelled estimate), estimated bill at last month's units (labelled estimate), monthly set-aside from billed history, payment counts and months without payment.
- **History now has a `payment` column** (RawExtraction + JSON Schema + normaliser + context). The prompt merges a separate "Billing & Payment History" table into the units history by month (KE prints them separately).
- **Net metering (LESCO_0005):** several meter rows (import/export/net) are printed and history units are negative. The first (main) row feeds the Level 1 readings, the other rows go to other_printed, and `parseNumber` now keeps a leading minus. Net-metering evidence ("NET METERING CONNECTION", export rows) is captured in other_printed for Q1.
- **Not charges:** opening balance, payments/adjustment, previous/remaining dues and payable lines printed under the KE "Bill Calculation" table are excluded from charges by a prompt rule.
- **"NOT TO BE PAID"** in the late-amount box → `payable_after_due_date: []` → null.

## 2026-12-04 (first live runs)

- **Models (cheap, chosen from OpenRouter's live list, key capped at USD 0.50):** extraction `google/gemini-3.1-flash-lite` (vision, structured outputs, USD 0.25/1.50 per M tokens); answers `deepseek/deepseek-v4.1-flash-1017` (text + tools, USD 0.02/0.20 per M). The first full test-set run (10 bills, 120 answers, 225 calls) cost USD 0.09.
- **KESC_0008 golden values matched on the first live run** (tariff, load, current bill, all three taxes, units, 83.39/16.61 split, all 8 checks pass).
- **Bar-chart history was skipped** at first (model took only the 3-row payment table). The prompt now says how KE draws history (values on bars, year labels above). The normaliser infers missing years (`inferHistoryYears`): a year-less row takes the consecutive month from its dated neighbour, but only if the printed month name matches.
- **IESCO/LESCO subtotal:** the model added Total FPA into total_charges (3037 instead of the printed 2770). The prompt now names the printed subtotal per provider ("Net Electricity Charges"). C2/C5 now flag those bills because the bill adds FPA after its own subtotal: a correct flag on an as-printed value.
- **Prompt fingerprint in every cache key** (`EXTRACT_VERSION`), so a prompt change never reuses stale cached extractions.
- **Source chips** match amounts with digit boundaries and only for values ≥ 10 ("20" matched inside "2025" before).
- **Empty final answer** after a tool loop (seen once with the DeepSeek model) now retries once in metrics-only mode; fallback answers are never cached, so a rerun recomputes only failed rows.

## 2026-12-05

- **Bill route changed from `/bill/[id]` to `/bill?id=<hash>`.** On the owner's Windows machine (8 GB RAM, ~1 GB free) `next dev` crashed with "static paths worker exited with code 3221225794" (0xC0000142, a child process failing to initialise) whenever a bill page opened: Next spawns that worker only for dynamic segments. With a query parameter the route is static, so no worker is spawned, in dev or in production. The id is an image hash that only exists in the browser's IndexedDB anyway, so nothing needed a server-rendered path.

## 2026-12-05 (UX simplification, owner feedback)

- **The user decides when the AI sees the bill.** Upload shows the image and a "Read this bill" button; no model call happens until it's pressed (in-flight reads still resume after navigation).
- **Pan-and-zoom viewer** so people can verify numbers: drag, wheel/trackpad, pinch, double-click/double-tap, keyboard (+ − 0, arrows), zoom buttons, fit, full screen. The image starts fit-to-frame (whole bill visible) and can't be dragged out of view.
- **"No electricity bill found"** screen with plain reasons and next steps. It shows when the model says it isn't a bill, or when none of the core bill values (payable, current bill, units, due date, month, charges) were found.
- **Same layout on every bill.** A fixed 13-row "What we found on this bill" checklist always shows the same rows; missing ones say "Not on this bill" instead of disappearing (the owner saw different stats on different bills). A few plain sentences (late cost, units vs usual month, what this month costs, earlier dues/credit, net metering, whether the numbers add up) are built by code from the extracted values: no AI, same order every time.
- **Details folded away, one tap each** (spec 7.1 "three layers of disclosure"): charges and taxes tables, usage history chart, meter and dates, checks, all extracted data/JSON. Spec F3 is still met: summary amounts, dates, readings and both tables are on the page.
- **Desktop is two columns**: the big bill image (sticky) and the results. Chat opens as a drawer from suggested-question chips or a bottom "Ask a question" bar, and a tapped chip asks that question straight away.

## 2026-12-05 (fixed statement layout, owner feedback)
- Replaced the mixed red/grey sentence list and the 13-row checklist with one statement in a fixed order. Missing values stay in place as "Not on this bill". Full rules: docs/superpowers/specs/2026-12-05-bill-statement-design.md.
- One meaning per colour: volt = what you pay / this bill; alert = money lost or owed, or a failed sum; green = credit or a passed sum; ink-3 = not printed.
- Failed sums now show their exact numbers inline instead of "compare the values below".
- C2/C5 false alarms fixed: LESCO/IESCO print FPA after the "Net Electricity Charges" subtotal (IESCO_0004: 3,037 − 267 = 2,770; 3,267 + 267 ≈ 3,535). A credit larger than the bill is printed as 0 payable (KESC_0004). Checks are re-run on display so saved bills get the new rules. Extracted values are unchanged.
