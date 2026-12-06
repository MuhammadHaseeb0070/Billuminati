/**
 * Run the pipeline once on the training bills and commit the results, so anyone can open
 * the samples in the app without a key ("Sample, precomputed").
 *   npm run samples            (uses .env.local; cached in .cache/)
 * Writes src/samples/index.json. Images/thumbnails are produced by sync-assets.
 */
import fs from "node:fs";
import path from "node:path";
import { extractBill, EXTRACT_VERSION } from "../src/core/extract";
import type { BillFacts } from "../src/core/schema";
import { fileCache, listImages, makeClient, parseArgs, prepareImage, readConfig, ROOT } from "./lib/node-env";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = readConfig();
  const dir = path.join(ROOT, "data/train/bills");
  const files = listImages(dir);
  if (!files.length) {
    console.error(`No training bills in ${dir}`);
    process.exit(2);
  }
  const cache = fileCache();
  const client = makeClient(cfg);
  const votes = Number(args.votes ?? cfg.votes);
  const out: BillFacts[] = [];
  for (const f of files) {
    const img = await prepareImage(path.join(dir, f));
    const key = `${img.hash}|${cfg.model}|v${votes}|${EXTRACT_VERSION}`;
    let facts = args["no-cache"] ? undefined : await cache.getFacts(key);
    if (!facts) {
      process.stdout.write(`reading ${f} … `);
      facts = await extractBill({ imageDataUrl: img.dataUrl, imageHash: img.hash, fileName: f, client, votes });
      await cache.setFacts(key, facts);
      console.log(`${facts.checks.filter((c) => c.status === "pass").length} checks passed`);
    } else console.log(`${f} (cached)`);
    out.push({ ...facts, fileName: f });
  }
  const target = path.join(ROOT, "src/samples/index.json");
  fs.writeFileSync(target, JSON.stringify(out, null, 1));
  console.log(`\nWrote ${out.length} samples to ${path.relative(ROOT, target)}`);
}
main();
