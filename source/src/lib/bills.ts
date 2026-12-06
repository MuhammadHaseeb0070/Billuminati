"use client";
/** Adding bills (upload / sample) and running extraction for the bill page. */
import type { BillFacts } from "@/core/schema";
import { prepareImage } from "./image";
import { billStore, type BillRecord } from "./store";

export interface SampleInfo {
  id: string;
  file: string;
  image: string;
  thumb: string;
}

export async function addUpload(file: File): Promise<string> {
  const img = await prepareImage(file);
  const existing = await billStore.get(img.hash);
  if (!existing) {
    await billStore.put({ id: img.hash, fileName: file.name || "bill.jpg", imageDataUrl: img.dataUrl, createdAt: new Date().toISOString() });
  }
  return img.hash;
}

let samplesCache: Promise<BillFacts[]> | null = null;
export function precomputedSamples(): Promise<BillFacts[]> {
  samplesCache ??= import("@/samples/index.json").then((m) => (m.default as unknown as BillFacts[]) ?? []).catch(() => []);
  return samplesCache;
}

export async function loadSampleManifest(): Promise<SampleInfo[]> {
  try {
    const r = await fetch("/samples/manifest.json", { cache: "force-cache" });
    return r.ok ? ((await r.json()) as SampleInfo[]) : [];
  } catch {
    return [];
  }
}

/** Opens a training bill. Uses precomputed results when committed; otherwise it's read like an upload. */
export async function openSample(s: SampleInfo): Promise<string> {
  const pre = (await precomputedSamples()).find((f) => f.fileName === s.file || f.fileName.replace(/\.[^.]+$/, "") === s.id);
  if (pre) {
    const rec: BillRecord = { id: pre.id, fileName: s.file, imageUrl: s.image, facts: { ...pre, fileName: s.file }, sample: true, createdAt: new Date().toISOString() };
    const existing = await billStore.get(pre.id);
    if (!existing?.facts) await billStore.put(rec);
    return pre.id;
  }
  const blob = await (await fetch(s.image)).blob();
  const file = new File([blob], s.file.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
  return addUpload(file);
}
