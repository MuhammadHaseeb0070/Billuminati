/**
 * Official way to produce output/level1.csv and output/level2.csv.
 *   cd source
 *   npm run generate -- --bills ./data/test/bills --templates ./data/test/csv --out ../output
 * Flags: --concurrency N  --votes N  --only KESC_0002[,LESCO_0001]  --no-cache
 */
import fs from "node:fs";
import path from "node:path";
import { runBatch, type BillStatus } from "../src/core/batch";
import { parseCsv } from "../src/core/csv";
import { isAppError } from "../src/core/errors";
import { fileCache, listImages, makeClient, noCache, parseArgs, prepareImage, readConfig, ROOT } from "./lib/node-env";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = readConfig();
  const bills = path.resolve(ROOT, String(args.bills ?? "./data/test/bills"));
  const templates = path.resolve(ROOT, String(args.templates ?? "./data/test/csv"));
  const out = path.resolve(ROOT, String(args.out ?? "../output"));
  const concurrency = Number(args.concurrency ?? cfg.concurrency);
  const votes = Number(args.votes ?? cfg.votes);
  const only = typeof args.only === "string" ? args.only.split(",").map((s) => s.trim()) : undefined;
  const useCache = !args["no-cache"];

  for (const [label, p] of [["bills folder", bills], ["templates folder", templates]] as const) {
    if (!fs.existsSync(p)) {
      console.error(`The ${label} doesn't exist: ${p}`);
      process.exit(2);
    }
  }
  const l1Path = path.join(templates, "level1.csv");
  const l2Path = path.join(templates, "level2.csv");
  if (!fs.existsSync(l1Path) || !fs.existsSync(l2Path)) {
    console.error(`Templates not found. Expected level1.csv and level2.csv in ${templates}`);
    process.exit(2);
  }

  const files = listImages(bills);
  const l1 = parseCsv(fs.readFileSync(l1Path, "utf8"));
  const l2 = parseCsv(fs.readFileSync(l2Path, "utf8"));
  console.log(`Billuminate generate  model=${cfg.model}${cfg.answerModel !== cfg.model ? ` answer=${cfg.answerModel}` : ""}  votes=${votes}  concurrency=${concurrency}  cache=${useCache ? "on" : "off"}`);
  console.log(`${files.length} images, ${l1.rows.length} level1 rows, ${l2.rows.length} level2 rows\n`);

  const ids = l1.rows.map((r) => Object.values(r)[0]);
  const total = only?.length ?? ids.length;
  const state = new Map<string, string>();
  const order: string[] = [];
  const t0 = Date.now();
  const line = (id: string, s: BillStatus) => {
    if (!order.includes(id)) order.push(id);
    const n = order.indexOf(id) + 1;
    let msg = "";
    switch (s.state) {
      case "reading": msg = "reading"; break;
      case "checking": msg = "checking"; break;
      case "answering": msg = `extracted · answering ${s.done}/${s.total}`; if (s.done !== s.total && s.done % 4 !== 0) return; break;
      case "done": msg = `extracted · ${s.checks} checks · ${s.answers}/${s.answers} answers`; break;
      case "error": msg = `ERROR ${s.code}: ${s.message}`; break;
      case "missing": msg = "no image found (all-null row)"; break;
      default: return;
    }
    if (state.get(id) === msg) return;
    state.set(id, msg);
    console.log(`[${n}/${total}] ${id.padEnd(12)} ${msg}`);
  };

  const ctrl = new AbortController();
  process.on("SIGINT", () => {
    console.log("\nCancelling… (cached results are kept; rerun to resume)");
    ctrl.abort();
  });

  try {
    const res = await runBatch({
      images: files.map((f) => ({ fileName: f, load: () => prepareImage(path.join(bills, f)) })),
      level1Template: l1,
      level2Template: l2,
      client: makeClient(cfg),
      concurrency,
      votes,
      answerWithImage: cfg.answerWithImage,
      cache: useCache ? fileCache() : noCache,
      signal: ctrl.signal,
      only,
      onProgress: (p) => line(p.billId, p.status),
      onLog: (l) => (l.startsWith("audit") ? undefined : console.log("  " + l)),
    });

    fs.mkdirSync(out, { recursive: true });
    if ("error" in res.report.validation) {
      console.error(`\n${res.report.validation.error}`);
      fs.writeFileSync(path.join(out, "run-report.json"), JSON.stringify(res.report, null, 2));
      process.exit(1);
    }
    fs.writeFileSync(path.join(out, "level1.csv"), res.level1Csv, "utf8");
    fs.writeFileSync(path.join(out, "level2.csv"), res.level2Csv, "utf8");
    fs.writeFileSync(path.join(out, "run-report.json"), JSON.stringify(res.report, null, 2));

    console.log("\nSummary");
    console.log("bill".padEnd(13) + "status".padEnd(16) + "checks".padEnd(9) + "answers".padEnd(9) + "re-read".padEnd(10) + "time");
    for (const b of res.report.bills) {
      const ch = b.checks ? `${b.checks.passed}/${b.checks.applicable}` : "-";
      const an = `${b.answers.ok}/${b.answers.total}`;
      const rr = b.reread ? `${b.reread.accepted.length ? "fixed" : "kept"}` : "-";
      const t = ((b.extractMs ?? 0) + (b.answerMs ?? 0)) / 1000;
      console.log(b.billId.padEnd(13) + b.status.padEnd(16) + ch.padEnd(9) + an.padEnd(9) + rr.padEnd(10) + (b.cached ? "cached" : `${t.toFixed(1)}s`));
    }
    const u = res.report.usage;
    console.log(`\n${u.calls} model calls · ${u.promptTokens.toLocaleString()} prompt + ${u.completionTokens.toLocaleString()} completion tokens${u.costUsd ? ` · $${u.costUsd}` : ""} · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    console.log(`Validated: level1.csv ${res.report.validation.level1Rows} rows, level2.csv ${res.report.validation.level2Rows} rows`);
    console.log(`Wrote ${path.relative(process.cwd(), path.join(out, "level1.csv"))}, level2.csv and run-report.json`);
  } catch (e) {
    if (isAppError(e)) {
      console.error(`\n${e.message}${e.detail ? `\n(${e.detail.slice(0, 300)})` : ""}`);
      process.exit(1);
    }
    throw e;
  }
}

main();
