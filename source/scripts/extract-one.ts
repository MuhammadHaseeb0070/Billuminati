/** Debug: print BillFacts for one bill.  npm run extract -- ./data/train/bills/KESC_0008.png [--votes 3] */
import path from "node:path";
import { extractBill } from "../src/core/extract";
import { isAppError } from "../src/core/errors";
import { makeClient, parseArgs, positional, prepareImage, readConfig } from "./lib/node-env";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const file = positional(args)[0];
  if (!file) {
    console.error("Usage: npm run extract -- <image> [--votes N]");
    process.exit(2);
  }
  const cfg = readConfig();
  const img = await prepareImage(file);
  const t0 = Date.now();
  try {
    const facts = await extractBill({
      imageDataUrl: img.dataUrl,
      imageHash: img.hash,
      fileName: path.basename(file),
      client: makeClient(cfg),
      votes: Number(args.votes ?? 1),
      onStage: (s) => console.error(`… ${s}`),
    });
    console.log(JSON.stringify(facts, null, 2));
    console.error(`\n${((Date.now() - t0) / 1000).toFixed(1)}s · checks: ${facts.checks.map((c) => `${c.id}:${c.status}`).join(" ")}`);
  } catch (e) {
    if (isAppError(e)) {
      console.error(`${e.code}: ${e.message}${e.detail ? ` (${e.detail.slice(0, 300)})` : ""}`);
      process.exit(1);
    }
    throw e;
  }
}
main();
