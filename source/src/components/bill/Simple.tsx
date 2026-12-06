"use client";
import { AlertTriangle, Check, FileQuestion, KeyRound, Lock, ScanText } from "lucide-react";
import type { AppError } from "@/core/errors";
import { Button, ICON } from "../ui";

/* ---------- Before reading: the user decides when the AI sees the bill ---------- */
export function ReadyToRead({ connected, onRead, onConnect, onChange, fileName }: { connected: boolean; onRead: () => void; onConnect: () => void; onChange: () => void; fileName: string }) {
  return (
    <section className="rounded-[16px] border border-line bg-surface p-5 sm:p-7" aria-labelledby="ready-h">
      <ScanText size={28} strokeWidth={1.5} className="text-ink-2" aria-hidden />
      <h1 id="ready-h" className="mt-3 text-[24px] sm:text-[28px] font-semibold display">Check the photo, then read the bill</h1>
      <p className="mt-2 text-ink-2 text-[16px]">Zoom in on the image to make sure the amounts and dates are sharp and the whole bill is in view. Nothing is sent anywhere until you press the button.</p>
      <ul className="mt-4 space-y-1.5 text-[14px] text-ink-2">
        <li className="flex gap-2"><Check size={16} strokeWidth={2} className="text-credit mt-0.5 shrink-0" aria-hidden />Works with K-Electric, LESCO and IESCO bills</li>
        <li className="flex gap-2"><Lock size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden />Names, CNIC and account numbers are never read out</li>
      </ul>
      <div className="mt-6 flex flex-wrap gap-2">
        {connected ? (
          <Button size="lg" onClick={onRead} icon={<ScanText {...ICON} aria-hidden />}>
            Read this bill
          </Button>
        ) : (
          <Button size="lg" onClick={onConnect} icon={<KeyRound {...ICON} aria-hidden />}>
            Connect to read this bill
          </Button>
        )}
        <Button size="lg" variant="secondary" onClick={onChange}>
          Choose a different photo
        </Button>
      </div>
      <p className="mt-3 text-[12px] text-ink-3 truncate">{fileName} · takes about 10 to 30 seconds</p>
    </section>
  );
}

/* ---------- Not a bill / unreadable ---------- */
export function NoBillFound({ problem, onRetry, onChange, onUseAnyway }: { problem: AppError; onRetry: () => void; onChange: () => void; onUseAnyway?: () => void }) {
  const notBill = problem.code === "not_a_bill";
  return (
    <section role="alert" className="rounded-[16px] border border-line bg-surface p-5 sm:p-7">
      {notBill ? <FileQuestion size={32} strokeWidth={1.5} className="text-alert" aria-hidden /> : <AlertTriangle size={32} strokeWidth={1.5} className="text-alert" aria-hidden />}
      <h1 className="mt-3 text-[24px] sm:text-[28px] font-semibold display">{notBill ? "No electricity bill found" : "This bill is hard to read"}</h1>
      <p className="mt-2 text-[16px] text-ink-2">
        {notBill
          ? "We couldn't find a K-Electric, LESCO or IESCO electricity bill in this image. It may be a different document, or the photo may be too far away or cut off."
          : "Most of the important numbers couldn't be read. Retake the photo flat, in good light, with the whole bill in the frame."}
      </p>
      <ul className="mt-4 space-y-1 text-[14px] text-ink-2 list-disc pl-5">
        <li>Use a photo or screenshot of the whole first page of the bill</li>
        <li>Hold the camera straight above the bill, without shadows</li>
        <li>PDFs and HEIC photos must be saved as PNG or JPG first</li>
      </ul>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="lg" onClick={onChange}>Choose another photo</Button>
        <Button size="lg" variant="secondary" onClick={onRetry}>Read it again</Button>
        {onUseAnyway && <Button size="lg" variant="ghost" onClick={onUseAnyway}>Show what was found</Button>}
      </div>
    </section>
  );
}
