"use client";
import { Check } from "lucide-react";
import type { ExtractStage } from "@/core/extract";
import { Button, cx, Skeleton } from "../ui";

const STEPS: { key: ExtractStage[]; label: string }[] = [
  { key: ["reading"], label: "Reading the bill" },
  { key: ["checking", "rereading"], label: "Checking the numbers" },
  { key: ["ready"], label: "Ready" },
];

export function ReadingState({ stage, onCancel }: { stage: ExtractStage; onCancel: () => void }) {
  const idx = STEPS.findIndex((s) => s.key.includes(stage));
  return (
    <div className="space-y-4">
      <div className="rounded-[16px] border border-line bg-surface p-5 sm:p-6">
        <ol className="space-y-3" aria-live="polite">
          {STEPS.map((s, i) => {
            const done = i < idx;
            const active = i === idx;
            return (
              <li key={s.label} className="flex items-center gap-3">
                <span className={cx("w-6 h-6 rounded-full grid place-items-center border", done ? "bg-ink border-ink text-bg" : active ? "border-volt" : "border-line")}>
                  {done ? <Check size={14} strokeWidth={2.5} aria-hidden /> : active ? <span className="w-2 h-2 rounded-full bg-volt animate-pulse" aria-hidden /> : null}
                </span>
                <span className={cx(active ? "font-semibold" : done ? "text-ink" : "text-ink-3")}>
                  {s.label}
                  {active && stage === "rereading" ? " (taking a second look at a few fields)" : ""}
                  {active && <span className="sr-only"> in progress</span>}
                  {done && <span className="sr-only"> done</span>}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-4 text-[13px] text-ink-2">Usually 10 to 40 seconds, depending on the model.</p>
        <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {/* Skeletons in the shape of the final layout */}
      <div className="rounded-[16px] border border-line bg-surface p-6 space-y-3" aria-hidden>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-5 w-36" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-hidden>
        <Skeleton className="h-[112px]" />
        <Skeleton className="h-[112px]" />
        <Skeleton className="h-[112px] col-span-2 sm:col-span-1" />
      </div>
      <Skeleton className="h-56 w-full rounded-[16px]" />
    </div>
  );
}
