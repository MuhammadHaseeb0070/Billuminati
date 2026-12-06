/** Debug: answer one question about one bill.  npm run ask -- ./data/train/bills/KESC_0008.png "How much is tax?" */
import path from "node:path";
import { answerQuestion } from "../src/core/answer";
import { extractBill, EXTRACT_VERSION } from "../src/core/extract";
import { fileCache, makeClient, parseArgs, positional, prepareImage, readConfig } from "./lib/node-env";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [file, question] = positional(args);
  if (!file || !question) {
    console.error('Usage: npm run ask -- <image> "question" [--csv]');
    process.exit(2);
  }
  const cfg = readConfig();
  const client = makeClient(cfg);
  const img = await prepareImage(file);
  const cache = fileCache();
  const key = `${img.hash}|${cfg.model}|v1|${EXTRACT_VERSION}`;
  let facts = await cache.getFacts(key);
  if (!facts) {
    facts = await extractBill({ imageDataUrl: img.dataUrl, imageHash: img.hash, fileName: path.basename(file), client });
    await cache.setFacts(key, facts);
  }
  const res = await answerQuestion({
    facts,
    question,
    mode: args.csv ? "csv" : "chat",
    client,
    onToken: args.csv ? undefined : (d) => process.stdout.write(d),
    onReset: () => process.stdout.write("\n[…revising]\n"),
  });
  if (args.csv) console.log(res.text);
  console.log("\n");
  for (const s of res.steps) console.log(`  ${s.label}: ${s.expression} = ${s.result ?? s.error}`);
  console.log(`  audit: ${res.audit.checked} numbers, unsupported ${JSON.stringify(res.audit.unsupported)}, revised ${res.audit.revised}`);
  console.log(`  sources: ${res.sources.map((s) => s.label).join(", ")}`);
}
main();
