"use client";
import { useEffect, useRef, useState } from "react";
import { toAppError } from "@/core/errors";
import { explainLine, type ExplainLang } from "@/core/explain";
import type { BillFacts } from "@/core/schema";
import { useConnection } from "@/lib/connection";
import { glossaryFor } from "@/lib/glossary";
import { pkr } from "@/lib/format";
import { explainStore } from "@/lib/store";
import { Sheet } from "../Sheet";
import { Button, cx, Money, Skeleton } from "../ui";
import type { LineTap } from "./Sections";

export function ExplainSheet({ facts, line, onClose }: { facts: BillFacts; line: LineTap | null; onClose: () => void }) {
  const { getClient, openConnect, conn } = useConnection();
  const [lang, setLang] = useState<ExplainLang>("en");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const g = line ? glossaryFor(line.label, line.type) : null;

  useEffect(() => {
    if (!line) return;
    const key = `${facts.id}|${line.kind}|${line.label}|${line.amount}|${lang}`;
    let alive = true;
    setText("");
    setErr(null);
    (async () => {
      const cached = await explainStore.get(key);
      if (!alive) return;
      if (cached) return setText(cached);
      let client;
      try {
        client = getClient("question");
      } catch (e) {
        return setErr(toAppError(e).message);
      }
      if (!client) return;
      ctrl.current?.abort();
      ctrl.current = new AbortController();
      setBusy(true);
      try {
        let acc = "";
        const out = await explainLine({
          facts, label: line.label, amount: pkr(line.amount), kind: line.kind, lang, client, signal: ctrl.current.signal,
          onToken: (d) => { acc += d; if (alive) setText(acc); },
        });
        if (alive) setText(out);
        await explainStore.put(key, out);
      } catch (e) {
        const a = toAppError(e);
        if (alive && a.code !== "aborted") setErr(a.message);
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => {
      alive = false;
      ctrl.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line, lang, conn.mode]);

  return (
    <Sheet open={!!line} onClose={onClose} title={line?.label ?? ""}>
      {line && (
        <div>
          <p className="text-[22px] font-semibold"><Money value={line.amount} /></p>
          <p className="text-[13px] text-ink-2">{line.kind === "tax" ? "Tax / government charge" : "Charge"}{g ? ` · ${g.term}` : ""}</p>

          <div role="radiogroup" aria-label="Language" className="mt-4 inline-grid grid-cols-2 p-1 rounded-[12px] bg-surface-2">
            {([["en", "English"], ["ur", "اردو"]] as const).map(([v, l]) => (
              <button key={v} role="radio" aria-checked={lang === v} onClick={() => setLang(v)} className={cx("h-9 px-4 rounded-[10px] text-[14px] font-medium", lang === v ? "bg-surface border border-line" : "text-ink-2", v === "ur" && "font-urdu")}>
                {l}
              </button>
            ))}
          </div>

          <div className="mt-4 min-h-[96px]" aria-live="polite">
            {g && lang === "en" && !text && !busy && <p className="text-ink-2">{g.text}</p>}
            {err ? (
              <p className="text-alert text-[14px]">{err}</p>
            ) : !getClientSafe(conn.mode) && !text ? (
              <div className="space-y-3">
                {g && lang === "ur" && <p className="text-ink-2">{g.text}</p>}
                <p className="text-ink-2 text-[14px]">Connect a key or use demo access for a plain explanation of this line on your bill.</p>
                <Button size="sm" onClick={() => openConnect()}>Connect</Button>
              </div>
            ) : text ? (
              <p className={cx(lang === "ur" ? "urdu text-[18px]" : "text-[16px] leading-relaxed", busy && "caret")} dir={lang === "ur" ? "rtl" : "ltr"} lang={lang === "ur" ? "ur" : "en"}>
                {text}
              </p>
            ) : busy ? (
              <div className="space-y-2" aria-label="Writing an explanation">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ) : null}
          </div>
        </div>
      )}
    </Sheet>
  );
}

const getClientSafe = (mode: string) => mode !== "none";
