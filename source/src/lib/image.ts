/**
 * Browser image prep (spec 4.1 step 1, 9.4): validate, EXIF-rotate, downscale to long side
 * <= 2000 px, JPEG q0.9; step quality down only if the payload would exceed 2.5 MB.
 * Never crops, thresholds or recolours (grey redaction boxes must stay visible).
 */
import { AppError } from "@/core/errors";
import { sha256Hex } from "@/core/extract";

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_PAYLOAD = 2.5 * 1024 * 1024;
const OK_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];

export interface PreparedImage {
  dataUrl: string;
  hash: string;
  fileName: string;
  width: number;
  height: number;
}

export function checkFile(file: File): void {
  const extOk = /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!OK_TYPES.includes(file.type) && !extOk) throw new AppError("file_type");
  if (file.size > MAX_FILE_BYTES) throw new AppError("file_too_large");
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new AppError("image_decode");
  }
}

async function encode(bitmap: ImageBitmap, w: number, h: number, quality: number): Promise<Blob> {
  if (typeof OffscreenCanvas !== "undefined") {
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return c.convertToBlob({ type: "image/jpeg", quality });
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new AppError("image_decode"))), "image/jpeg", quality));
}

export async function prepareImage(file: File | Blob, fileName = (file as File).name ?? "bill.jpg"): Promise<PreparedImage> {
  if (file instanceof File) checkFile(file);
  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const bitmap = await decode(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  let quality = 0.9;
  let blob = await encode(bitmap, w, h, quality);
  while (blob.size > MAX_PAYLOAD && quality > 0.55) {
    quality -= 0.1;
    blob = await encode(bitmap, w, h, quality);
  }
  bitmap.close?.();
  return { dataUrl: await blobToDataUrl(blob), hash, fileName, width: w, height: h };
}
