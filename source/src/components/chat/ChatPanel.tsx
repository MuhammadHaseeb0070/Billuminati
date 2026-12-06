"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, KeyRound, MessageSquarePlus, Square } from "lucide-react";
import { answerQuestion, HISTORY_TURNS } from "@/core/answer";
import { toAppError } from "@/core/errors";
import type { BillFacts } from "@/core/schema";
import { useConnection } from "@/lib/connection";
import { useKeyboardInset } from "@/lib/hooks";
import { chatStore, type ChatMessageRecord } from "@/lib/store";
import { Button, cx } from "../ui";
import { AnswerCard } from "./AnswerCard";

const uid = () => Math.random().toString(36).slice(2, 10);

export function suggestions(facts: BillFacts[]): string[] {
  if (facts.length > 1) return ["Why is one bill higher than the other?", "Which bill used more units?", "How do the taxes compare?", "Which bill has the higher cost per unit?"];
  const f = facts[0];
  const l = f.level1;
  const s: string[] = [];
  s.push("What should I watch out for?");
  if (l.total_taxes !== null || l.taxes.length) s.push("How much of my bill is taxes?");
  if (l.payable_after_due_date !== null && (l.payable_within_due_date ?? 0) >= 1) s.push("What if I pay late?");
  if (f.history.some((h) => h.units !== null)) s.push("Is this month higher than usual?");
  if (l.charges.some((c) => c.type === "fpa")) s.push("Explain the FPA charge");
  if (f.history.filter((h) => h.units !== null).length > 1) s.push("Which month was my highest?");
  if (l.charges.some((c) => c.type === "energy")) s.push("How was my energy charge calculated?");
  if (s.length < 4 && l.arrears) s.push("Why do I have arrears?");
  if (s.length < 4 && l.due_date) s.push("When is my bill due?");
  return s.slice(0, 6);
}

export function ChatPanel({
  facts,
  threadId,
  className,
  autoFocus,
  title = "Ask about this bill",
  onClose,
  composerOffset = 0,
  initialQuestion,
}: {
  /** Asked automatically once when the panel opens (from a suggestion chip on the bill). */
  initialQuestion?: string;
  facts: BillFacts[];
  threadId: string;
  className?: string;
  autoFocus?: boolean;
  title?: string;
  onClose?: () => void;
  composerOffset?: number;
}) {
  const { conn, getClient, openConnect, ready } = useConnection();
  const [msgs, setMsgs] = useState<ChatMessageRecord[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const ctrl = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const kb = useKeyboardInset();
  const contextCache = useRef(new Map<string, string>());
  const connected = conn.mode !== "none";

  const [loaded, setLoaded] = useState(false);
  const askedInitial = useRef<string | null>(null);
  useEffect(() => {
    setLoaded(false);
    chatStore.get(threadId).then((m) => {
      setMsgs(m);
      setLoaded(true);
    });
  }, [threadId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  useEffect(() => {
    if (autoFocus && connected) ta.current?.focus();
  }, [autoFocus, connected]);

  const persist = (m: ChatMessageRecord[]) => chatStore.put(threadId, m.filter((x) => x.content || x.error));

  const ask = useCallback(
    async (question: string, base: ChatMessageRecord[]) => {
      const q = question.trim();
      if (!q || busy) return;
      let client;
      try {
        client = getClient("question");
      } catch (e) {
        const err = toAppError(e);
        const next = [...base, { id: uid(), role: "user" as const, content: q, createdAt: new Date().toISOString() }, { id: uid(), role: "assistant" as const, content: "", error: err.toJSON(), createdAt: new Date().toISOString() }];
        setMsgs(next);
        persist(next);
        return;
      }
      if (!client) {
        openConnect("Connect a key or use demo access to ask questions.");
        return;
      }
      const userMsg: ChatMessageRecord = { id: uid(), role: "user", content: q, createdAt: new Date().toISOString() };
      const aId = uid();
      let draft: ChatMessageRecord = { id: aId, role: "assistant", content: "", createdAt: new Date().toISOString() };
      const history = base.filter((m) => !m.error && m.content).map((m) => ({ role: m.role, content: m.content }));
      setMsgs([...base, userMsg, draft]);
      setInput("");
      setBusy(true);
      setStatus("thinking");
      setAnnounce("");
      ctrl.current = new AbortController();
      const update = (patch: Partial<ChatMessageRecord>) => {
        draft = { ...draft, ...patch };
        setMsgs([...base, userMsg, draft]);
      };
      try {
        const res = await answerQuestion({
          facts: facts.length === 1 ? facts[0] : facts,
          question: q,
          mode: "chat",
          client,
          history,
          signal: ctrl.current.signal,
          contextCache: contextCache.current,
          onToken: (d) => update({ content: draft.content + d }),
          onReset: () => update({ content: "" }),
          onStep: (s) => update({ steps: [...(draft.steps ?? []), s] }),
          onStatus: (s) => setStatus(s),
        });
        update({ content: res.text, steps: res.steps, sources: res.sources, audit: { unsupported: res.audit.unsupported, revised: res.audit.revised, stillUnsupported: res.audit.stillUnsupported } });
        setAnnounce(res.text);
      } catch (e) {
        const err = toAppError(e);
        if (err.code === "aborted") update({ content: draft.content || "Stopped.", steps: draft.steps });
        else update({ content: "", error: err.toJSON() });
      } finally {
        setBusy(false);
        setStatus(null);
        persist([...base, userMsg, draft]);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, facts, getClient, openConnect, threadId],
  );

  useEffect(() => {
    if (!initialQuestion || !loaded || !ready || !connected || busy) return;
    if (askedInitial.current === initialQuestion) return;
    askedInitial.current = initialQuestion;
    ask(initialQuestion, msgs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion, loaded, ready, connected]);

  const regenerate = (idx: number) => {
    const userIdx = idx - 1;
    if (userIdx < 0 || msgs[userIdx].role !== "user") return;
    ask(msgs[userIdx].content, msgs.slice(0, userIdx));
  };

  const newChat = async () => {
    ctrl.current?.abort();
    await chatStore.clear(threadId);
    setMsgs([]);
  };

  const chips = suggestions(facts);
  const dropped = msgs.length > HISTORY_TURNS * 2;

  // auto-grow textarea
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  return (
    <section className={cx("flex flex-col min-h-0 bg-bg", className)} aria-labelledby={`chat-h-${threadId}`}>
      <div className="flex items-center gap-2 px-4 h-14 border-b border-line shrink-0">
        <h2 id={`chat-h-${threadId}`} className="font-semibold flex-1 truncate">
          {title}
        </h2>
        {msgs.length > 0 && (
          <button onClick={newChat} className="h-9 px-2.5 rounded-[10px] text-[13px] text-ink-2 hover:text-ink hover:bg-surface-2 inline-flex items-center gap-1.5">
            <MessageSquarePlus size={16} strokeWidth={1.5} aria-hidden /> New chat
          </button>
        )}
        {onClose && (
          <button onClick={onClose} className="h-9 px-3 rounded-[10px] text-[14px] text-ink-2 hover:text-ink hover:bg-surface-2">
            Done
          </button>
        )}
      </div>

      <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto scroll-thin px-4 py-4 space-y-4">
        {msgs.length === 0 ? (
          <div className="pt-2">
            <p className="text-[22px] font-semibold display max-w-[18ch]">Ask anything about {facts.length > 1 ? "these bills" : "this bill"}</p>
            <p className="text-ink-2 text-[14px] mt-1">Answers use only what&apos;s printed on the bill. A calculator does the maths.</p>
          </div>
        ) : (
          <>
            {dropped && <p className="text-center text-[12px] text-ink-3">Older messages aren&apos;t used for new answers.</p>}
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-[16px] rounded-br-[6px] bg-surface-2 px-4 py-2.5 text-[15px] whitespace-pre-wrap break-words">{m.content}</p>
                </div>
              ) : (
                <AnswerCard
                  key={m.id}
                  msg={m}
                  streaming={busy && i === msgs.length - 1}
                  status={busy && i === msgs.length - 1 ? status : null}
                  onRegenerate={!busy ? () => regenerate(i) : undefined}
                  onAction={(a) => a === "connect" && openConnect()}
                />
              ),
            )}
          </>
        )}
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
      </div>

      <div className="shrink-0 px-3 pt-2 pb-safe border-t border-line bg-bg" style={{ paddingBottom: `max(12px, calc(env(safe-area-inset-bottom) + ${composerOffset}px))`, transform: kb && composerOffset ? `translateY(-${Math.max(0, kb - composerOffset)}px)` : undefined }}>
        {connected && chips.length > 0 && msgs.length < 2 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2 -mx-3 px-3" aria-label="Suggested questions">
            {chips.map((c) => (
              <button key={c} onClick={() => ask(c, msgs)} disabled={busy} className="shrink-0 h-9 px-3 rounded-full border border-line bg-surface text-[13px] text-ink-2 hover:text-ink hover:border-ink-3 disabled:opacity-50">
                {c}
              </button>
            ))}
          </div>
        )}
        {!ready ? null : connected ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(input, msgs);
            }}
            className="flex items-end gap-2 rounded-[16px] border border-line bg-surface p-1.5 pl-3.5 shadow-[var(--shadow-float)] focus-within:border-ink-3"
          >
            <label htmlFor={`q-${threadId}`} className="sr-only">
              Your question
            </label>
            <textarea
              id={`q-${threadId}`}
              ref={ta}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(input, msgs);
                }
              }}
              placeholder="Ask a question…"
              className="flex-1 resize-none bg-transparent py-2 text-[16px] leading-6 placeholder:text-ink-3 outline-none max-h-40"
            />
            {busy ? (
              <button type="button" onClick={() => ctrl.current?.abort()} aria-label="Stop" className="w-10 h-10 shrink-0 rounded-[12px] bg-surface-2 grid place-items-center">
                <Square size={16} strokeWidth={2} aria-hidden />
              </button>
            ) : (
              <button type="submit" disabled={!input.trim()} aria-label="Send" className="w-10 h-10 shrink-0 rounded-[12px] bg-ink text-bg grid place-items-center disabled:opacity-30">
                <ArrowUp size={20} strokeWidth={2} aria-hidden />
              </button>
            )}
          </form>
        ) : (
          <div className="rounded-[16px] border border-line bg-surface p-3 flex items-center gap-3">
            <p className="flex-1 text-[14px] text-ink-2">Connect a key or use demo access to ask questions.</p>
            <Button size="sm" onClick={() => openConnect()} icon={<KeyRound size={16} strokeWidth={1.5} aria-hidden />}>
              Connect
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
