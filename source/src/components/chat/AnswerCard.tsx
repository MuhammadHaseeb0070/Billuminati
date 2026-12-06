"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { Calculator, ChevronDown, Copy, RefreshCw } from "lucide-react";
import type { ChatMessageRecord } from "@/lib/store";
import { highlightSource } from "../bill/highlight";
import { Button, cx, useToast } from "../ui";

const Markdown = dynamic(() => import("./Markdown"), { ssr: false, loading: () => null });

export function AnswerCard({
  msg,
  streaming,
  status,
  onRegenerate,
  onAction,
}: {
  msg: ChatMessageRecord;
  streaming?: boolean;
  status?: string | null;
  onRegenerate?: () => void;
  onAction?: (action: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const steps = msg.steps ?? [];

  if (msg.error) {
    return (
      <div className="rounded-[16px] border border-line bg-surface p-4">
        <p className="text-alert">{msg.error.message}</p>
        <div className="mt-2 flex gap-2">
          {msg.error.action === "connect" || msg.error.action === "reenter_passcode" ? (
            <Button size="sm" onClick={() => onAction?.("connect")}>Open Connect</Button>
          ) : (
            onRegenerate && <Button size="sm" variant="secondary" onClick={onRegenerate} icon={<RefreshCw size={16} strokeWidth={1.5} aria-hidden />}>Retry</Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <article className="rounded-[16px] border border-line bg-surface p-4" aria-busy={streaming}>
      {msg.content ? (
        <div className="text-[15px] leading-relaxed">
          <Markdown text={msg.content} />
          {streaming && <span className="caret" aria-hidden />}
        </div>
      ) : (
        <p className="text-ink-2 text-[14px] flex items-center gap-2">
          {status === "calculating" ? <Calculator size={16} strokeWidth={1.5} className="text-volt-ink" aria-hidden /> : <span className="w-2 h-2 rounded-full bg-volt animate-pulse" aria-hidden />}
          {status === "calculating" ? "Calculating…" : status === "revising" ? "Double-checking the numbers…" : "Reading your bill…"}
        </p>
      )}
      {streaming && msg.content && status === "calculating" && (
        <p className="mt-2 text-[13px] text-ink-2 flex items-center gap-1.5"><Calculator size={14} strokeWidth={1.5} aria-hidden /> Calculating…</p>
      )}

      {!streaming && (steps.length > 0 || (msg.sources?.length ?? 0) > 0) && (
        <div className="mt-3 pt-3 border-t border-line">
          {steps.length > 0 && (
            <>
              <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink min-h-9">
                <ChevronDown size={16} strokeWidth={1.5} className={cx("transition-transform", open && "rotate-180")} aria-hidden />
                How this was worked out
              </button>
              {open && (
                <ul className="mt-1 mb-2 space-y-1">
                  {steps.map((s, i) => (
                    <li key={i} className="text-[13px] rounded-[10px] bg-surface-2 px-3 py-2">
                      <span className="text-ink-2">{s.label}: </span>
                      <span className="num break-all">{s.expression}</span>
                      <span className="num"> = {s.result !== undefined ? s.result.toLocaleString("en-US", { maximumFractionDigits: 4 }) : <span className="text-alert">{s.error}</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {(msg.sources?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1" aria-label="Bill fields used">
              {msg.sources!.map((s) => (
                <button key={s.id} onClick={() => highlightSource(s.id)} className="h-8 px-3 rounded-full border border-line text-[12.5px] text-ink-2 hover:text-ink hover:border-ink-3">
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!streaming && msg.content && (
        <div className="mt-2 -mb-1 flex gap-1">
          <button
            onClick={() => navigator.clipboard.writeText(msg.content).then(() => toast("Answer copied."))}
            className="h-9 px-2.5 rounded-[10px] text-[13px] text-ink-2 hover:text-ink hover:bg-surface-2 inline-flex items-center gap-1.5"
          >
            <Copy size={15} strokeWidth={1.5} aria-hidden /> Copy
          </button>
          {onRegenerate && (
            <button onClick={onRegenerate} className="h-9 px-2.5 rounded-[10px] text-[13px] text-ink-2 hover:text-ink hover:bg-surface-2 inline-flex items-center gap-1.5">
              <RefreshCw size={15} strokeWidth={1.5} aria-hidden /> Regenerate
            </button>
          )}
        </div>
      )}
    </article>
  );
}
