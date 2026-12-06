/**
 * Live accuracy check on the 5 training bills: prints a field-by-field report for manual review.
 *   npm run eval            [--only KESC_0008] [--votes 3] [--no-cache]
 * If data/train/expected.json exists ({ "KESC_0008": { "tariff": "A1-R", ... } }) fields are scored.
 */
import fs from "node:fs";
import path from "node:path";
import { extractBill, EXTRACT_VERSION } from "../src/core/extract";
import { LEVEL1_KEYS } from "../src/core/schema";
import { fileCache, listImages, makeClient, noCache, parseArgs, prepareImage, readConfig, ROOT } from "./lib/node-env";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = readConfig();
  const dir = path.join(ROOT, "data/train/bills");
  const only = typeof args.only === "string" ? args.only.split(",") : null;
  const files = listImages(dir).filter((f) => !only || only.includes(f.replace(/\.[^.]+$/, "")));
  const expectedPath = path.join(ROOT, "data/train/expected.json");
  const expected: Record<string, Record<string, unknown>> = fs.existsSync(expectedPath) ? JSON.parse(fs.readFileSync(expectedPath, "utf8")) : {};
  const cache = args["no-cache"] ? noCache : fileCache();
  const votes = Number(args.votes ?? 1);
  let right = 0;
  let scored = 0;
  const report: Record<string, unknown> = {};

  for (const f of files) {
    const id = f.replace(/\.[^.]+$/, "");
    const img = await prepareImage(path.join(dir, f));
    const key = `${img.hash}|${cfg.model}|v${votes}|${EXTRACT_VERSION}`;
    const t0 = Date.now();
    let facts = await cache.getFacts(key);
    if (!facts) {
      facts = await extractBill({ imageDataUrl: img.dataUrl, imageHash: img.hash, fileName: f, client: makeClient(cfg), votes });
      await cache.setFacts(key, facts);
    }
    console.log(`\n━━ ${id}  (${((Date.now() - t0) / 1000).toFixed(1)}s, ${facts.model})`);
    const exp = expected[id] ?? {};
    for (const k of LEVEL1_KEYS) {
      const got = JSON.stringify(facts.level1[k]);
      let mark = "  ";
      if (k in exp) {
        scored++;
        const ok = JSON.stringify(exp[k]) === got;
        if (ok) right++;
        mark = ok ? "✓ " : "✗ ";
        if (!ok) console.log(`${mark}${k.padEnd(24)} ${got}   expected ${JSON.stringify(exp[k])}`);
        else console.log(`${mark}${k.padEnd(24)} ${got}`);
      } else console.log(`${mark}${k.padEnd(24)} ${got}`);
    }
    if (facts.labels.charges.length) console.log(`   charge labels: ${facts.labels.charges.join(" | ")}`);
    if (facts.labels.taxes.length) console.log(`   tax labels:    ${facts.labels.taxes.join(" | ")}`);
    console.log(`   history: ${facts.history.map((h) => `${h.month ?? h.monthLabel}=${h.units}`).join(", ") || "(none)"}`);
    console.log(`   other: ${facts.otherPrinted.map((o) => `${o.label}: ${o.value}`).join("; ") || "(none)"}`);
    console.log(`   checks: ${facts.checks.map((c) => `${c.id}:${c.status}`).join(" ")}${facts.reread ? `  re-read ${JSON.stringify(facts.reread)}` : ""}`);
    for (const c of facts.checks.filter((c) => c.status === "fail")) console.log(`   ! ${c.id} ${c.detail}`);
    if (facts.notes) console.log(`   notes: ${facts.notes}`);
    report[id] = { level1: facts.level1, labels: facts.labels, history: facts.history, checks: facts.checks.map((c) => `${c.id}:${c.status}`) };
  }
  if (scored) console.log(`\nScored fields: ${right}/${scored} (${((right / scored) * 100).toFixed(1)}%)`);
  fs.writeFileSync(path.join(ROOT, "data/train/eval-report.json"), JSON.stringify(report, null, 2));
  console.log("\nWrote data/train/eval-report.json");
}
main();
