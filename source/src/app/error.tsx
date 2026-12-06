"use client";
import { RotateCcw } from "lucide-react";

/** Route error boundary: a friendly panel instead of a white screen (spec 9.1). */
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-[560px] px-4 py-16">
      <div role="alert" className="rounded-[16px] border border-line bg-surface p-6">
        <p className="text-[22px] font-semibold">Something went wrong on this page</p>
        <p className="text-ink-2 mt-1">Your bills are safe in this browser. Reload to try again.</p>
        <div className="mt-4 flex gap-2">
          <button onClick={() => reset()} className="h-11 px-4 rounded-[12px] bg-ink text-bg font-medium inline-flex items-center gap-2">
            <RotateCcw size={18} strokeWidth={1.5} aria-hidden /> Reload
          </button>
          <a href="/" className="h-11 px-4 rounded-[12px] border border-line inline-flex items-center">Go home</a>
        </div>
      </div>
    </main>
  );
}
