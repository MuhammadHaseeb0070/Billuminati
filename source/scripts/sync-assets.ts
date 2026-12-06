/**
 * Copies data/ into public/ so the app can serve:
 *   public/samples/<name>.jpg + .webp thumbnails (training bills, for "Try a sample")
 *   public/test-set/ (test bills + templates, for "Use bundled test set" on /batch)
 * Runs automatically before `dev` and `build`. Safe to run when data/ is empty.
 */
import fs from "node:fs";
import path from "node:path";
import { listImages, ROOT } from "./lib/node-env";

async function main() {
  let sharp: typeof import("sharp").default | null = null;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    sharp = null;
  }
  const pub = path.join(ROOT, "public");

  // Samples
  const train = path.join(ROOT, "data/train/bills");
  const sDir = path.join(pub, "samples");
  fs.mkdirSync(sDir, { recursive: true });
  const samples: { id: string; file: string; image: string; thumb: string }[] = [];
  for (const f of listImages(train)) {
    const id = f.replace(/\.[^.]+$/, "");
    const image = `${id}.jpg`;
    const thumb = `${id}.thumb.webp`;
    const src = path.join(train, f);
    const dstImg = path.join(sDir, image);
    const dstThumb = path.join(sDir, thumb);
    const stale = (p: string) => !fs.existsSync(p) || fs.statSync(p).mtimeMs < fs.statSync(src).mtimeMs;
    if (sharp) {
      if (stale(dstImg)) await sharp(src).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(dstImg);
      if (stale(dstThumb)) await sharp(src).rotate().resize({ width: 240, height: 320, fit: "cover", position: "top" }).webp({ quality: 70 }).toFile(dstThumb);
    } else {
      fs.copyFileSync(src, dstImg);
      fs.copyFileSync(src, dstThumb);
    }
    samples.push({ id, file: f, image: `/samples/${image}`, thumb: `/samples/${thumb}` });
  }
  fs.writeFileSync(path.join(sDir, "manifest.json"), JSON.stringify(samples, null, 1));

  // Test set
  const tBills = path.join(ROOT, "data/test/bills");
  const tCsv = path.join(ROOT, "data/test/csv");
  const tDir = path.join(pub, "test-set");
  fs.mkdirSync(path.join(tDir, "bills"), { recursive: true });
  const bills = listImages(tBills);
  for (const f of bills) {
    const dst = path.join(tDir, "bills", f);
    if (!fs.existsSync(dst)) fs.copyFileSync(path.join(tBills, f), dst);
  }
  const templates: string[] = [];
  for (const f of ["level1.csv", "level2.csv"]) {
    const src = path.join(tCsv, f);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(tDir, f));
      templates.push(f);
    }
  }
  fs.writeFileSync(path.join(tDir, "manifest.json"), JSON.stringify({ bills, templates }, null, 1));
  console.log(`sync-assets: ${samples.length} samples, ${bills.length} test bills, ${templates.length} templates`);
}
main();
