"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Columns2, FileText, Image as ImageIcon, MessageCircle, Trash2 } from "lucide-react";
import { Header } from "@/components/Header";
import { BillImage } from "@/components/bill/BillImage";
import { ExplainSheet } from "@/components/bill/ExplainSheet";
import { ReadingState } from "@/components/bill/ReadingState";
import { PROVIDER_NAME, type LineTap } from "@/components/bill/Sections";
import { NoBillFound, ReadyToRead } from "@/components/bill/Simple";
import { Statement } from "@/components/bill/Statement";
import { useBill } from "@/components/bill/useBill";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { Button, cx, ease, ErrorPanel, ICON, Skeleton } from "@/components/ui";
import { freshChecks } from "@/lib/summary";
import { monthName } from "@/core/metrics";
import type { BillFacts } from "@/core/schema";
import { useConnection } from "@/lib/connection";
import { useLayout } from "@/lib/hooks";
import { billStore, imageSrc } from "@/lib/store";

/** The read bill: one statement in a fixed order, then the chat, then quiet actions. */
function BillResult({ facts, onTap, onAsk }: { facts: BillFacts; onTap: (l: LineTap) => void; onAsk: (q?: string) => void }) {
  const router = useRouter();
  return (
    <Statement
      facts={facts}
      onTap={onTap}
      onAsk={onAsk}
      actions={
        <>
          <Button variant="ghost" size="sm" icon={<Columns2 size={18} strokeWidth={1.5} aria-hidden />} onClick={() => router.push(`/compare?a=${facts.id}`)}>
            Compare with another bill
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Trash2 size={18} strokeWidth={1.5} aria-hidden />}
            onClick={async () => {
              if (!confirm("Delete this bill and its chat from this device?")) return;
              await billStore.delete(facts.id);
              router.push("/");
            }}
          >
            Delete from this device
          </Button>
        </>
      }
    />
  );
}

type PhoneTab = "bill" | "image" | "ask";

export default function Page() {
  return (
    <Suspense>
      <BillPage />
    </Suspense>
  );
}

/** /bill?id=<image hash>. A query param (not /bill/[id]) so the route is static: no static-paths worker in dev. */
function BillPage() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const layout = useLayout();
  const reduce = useReducedMotion();
  const { state, start, retry, cancel, accepted, accept, connected } = useBill(id);
  const { openConnect } = useConnection();
  const [line, setLine] = useState<LineTap | null>(null);
  const [tab, setTab] = useState<PhoneTab>("bill");
  const [chatOpen, setChatOpen] = useState(false);
  const [askQ, setAskQ] = useState<string | undefined>();

  useEffect(() => {
    if (state.kind === "needs-connect") openConnect("Connect a key or use demo access to read this bill.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.kind]);

  if (state.kind === "missing" || !id) {
    return (
      <>
        <Header back />
        <main id="main" className="mx-auto max-w-[720px] px-4 py-10">
          <ErrorPanel title="This bill isn't on this device" message="Bills are stored only in the browser they were opened in." actionLabel="Add a bill" onAction={() => router.push("/")} />
        </main>
      </>
    );
  }

  const record = state.kind !== "loading" ? state.record : null;
  const src = record ? imageSrc(record) : "";
  const facts = state.kind === "ready" ? state.facts : null;
  const problem = state.kind === "ready" ? state.problem : null;
  const showFacts = facts && (!problem || (problem.code === "unreadable" && accepted));
  const reading = state.kind === "reading";

  const ask = (q?: string) => {
    setAskQ(q);
    if (layout === "phone") setTab("ask");
    else setChatOpen(true);
  };

  /* ---------- Main panel by state ---------- */
  let body: React.ReactNode;
  if (state.kind === "loading") body = <Skeleton className="h-64 w-full rounded-[16px]" />;
  else if (state.kind === "unread" || state.kind === "needs-connect")
    body = <ReadyToRead connected={connected} fileName={state.record.fileName} onRead={start} onConnect={() => openConnect("Connect a key or use demo access to read this bill.")} onChange={() => router.push("/")} />;
  else if (state.kind === "reading") body = <ReadingState stage={state.stage} onCancel={cancel} />;
  else if (state.kind === "error") {
    const e = state.error;
    body = (
      <ErrorPanel
        message={e.message}
        detail={e.detail}
        actionLabel={e.action === "connect" || e.action === "reenter_passcode" ? "Open Connect" : e.action === "choose_file" ? "Choose another file" : "Try again"}
        onAction={() => (e.action === "connect" || e.action === "reenter_passcode" ? openConnect() : e.action === "choose_file" ? router.push("/") : retry())}
      />
    );
  } else if (problem && !showFacts) {
    body = <NoBillFound problem={problem} onRetry={retry} onChange={() => router.push("/")} onUseAnyway={problem.code === "unreadable" ? accept : undefined} />;
  } else if (showFacts) body = <BillResult facts={facts!} onTap={setLine} onAsk={ask} />;

  const chatTitle = facts ? `Ask about this ${facts.level1.provider ? PROVIDER_NAME[facts.level1.provider] : ""} bill${facts.level1.bill_month ? ` (${monthName(facts.level1.bill_month)})` : ""}` : "Ask about this bill";
  const chatFacts = showFacts && facts ? { ...facts, checks: freshChecks(facts) } : null;
  const explain = facts && <ExplainSheet facts={facts} line={line} onClose={() => setLine(null)} />;

  /* ---------- Chat drawer (tablet + desktop) ---------- */
  const drawer = chatFacts && layout !== "phone" && (
    <AnimatePresence>
      {chatOpen && (
        <>
          <motion.div className="fixed inset-0 z-40 bg-[rgba(14,15,18,0.35)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setChatOpen(false)} aria-hidden />
          <motion.div
            role="dialog"
            aria-label={chatTitle}
            className={cx(
              "fixed z-50 bg-bg border border-line shadow-[var(--shadow-float)] flex flex-col overflow-hidden",
              layout === "tablet" ? "inset-x-0 bottom-0 h-[88dvh] mx-auto max-w-[760px] rounded-t-[20px]" : "right-0 top-0 bottom-0 w-[460px] max-w-[92vw] rounded-l-[20px]",
            )}
            initial={reduce ? { opacity: 0 } : layout === "tablet" ? { y: "100%" } : { x: "100%" }}
            animate={reduce ? { opacity: 1 } : { x: 0, y: 0 }}
            exit={reduce ? { opacity: 0 } : layout === "tablet" ? { y: "100%" } : { x: "100%" }}
            transition={{ duration: 0.32, ease }}
          >
            <ChatPanel facts={[chatFacts]} threadId={chatFacts.id} className="flex-1" autoFocus title={chatTitle} initialQuestion={askQ} onClose={() => setChatOpen(false)} />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  /* ---------- Desktop / wide: image left (sticky, big), bill right ---------- */
  if (layout === "desktop" || layout === "wide") {
    return (
      <>
        <Header back />
        <main id="main" className="mx-auto max-w-[1440px] px-6 lg:px-8 py-6 grid grid-cols-[minmax(0,1fr)_minmax(0,640px)] gap-6 lg:gap-8">
          <aside className="sticky top-[80px] self-start" aria-label="Bill image">
            {src ? <BillImage src={src} scanning={reading} height="calc(100dvh - 104px)" /> : <Skeleton className="h-[540px]" />}
          </aside>
          <div className="min-w-0">
            {body}
          </div>
        </main>
        {drawer}
        {explain}
      </>
    );
  }

  /* ---------- Tablet: one column, image on top ---------- */
  if (layout === "tablet") {
    return (
      <>
        <Header back />
        <main id="main" className="mx-auto max-w-[720px] px-6 pt-6 pb-6 space-y-4">
          {src && <BillImage src={src} scanning={reading} height={facts ? "420px" : "560px"} />}
          {body}
        </main>
        {drawer}
        {explain}
      </>
    );
  }

  /* ---------- Phone: tabs once the bill is read; before that, image + button ---------- */
  if (!chatFacts) {
    return (
      <>
        <Header back />
        <main id="main" className="px-4 pt-4 pb-10 space-y-4">
          {src && <BillImage src={src} scanning={reading} height="58dvh" />}
          {body}
        </main>
        {explain}
      </>
    );
  }
  return (
    <>
      <Header back />
      <main id="main" className="px-4 pt-4 pb-28">
        {tab === "image" ? <BillImage src={src} height="calc(100dvh - 160px)" /> : body}
      </main>
      {tab === "ask" && (
        <div className="fixed inset-x-0 top-14 bottom-[64px] z-30 flex flex-col">
          <ChatPanel facts={[chatFacts]} threadId={chatFacts.id} className="flex-1" autoFocus title={chatTitle} initialQuestion={askQ} />
        </div>
      )}
      <nav aria-label="Bill sections" className="fixed bottom-0 inset-x-0 z-40 bg-bg border-t border-line pb-safe">
        <div className="grid grid-cols-3 h-16">
          {(
            [
              ["bill", "Bill", FileText],
              ["image", "Image", ImageIcon],
              ["ask", "Ask", MessageCircle],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              onClick={() => {
                if (k === "ask") setAskQ(undefined);
                setTab(k);
                window.scrollTo({ top: 0 });
              }}
              aria-current={tab === k ? "page" : undefined}
              className={cx("flex flex-col items-center justify-center gap-0.5 text-[12px] font-medium relative", tab === k ? "text-ink" : "text-ink-3")}
            >
              {tab === k && <span className="absolute top-0 h-[3px] w-10 rounded-b-full bg-volt" aria-hidden />}
              <Icon {...ICON} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </nav>
      {explain}
    </>
  );
}
