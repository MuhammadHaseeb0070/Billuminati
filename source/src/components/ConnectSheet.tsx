"use client";
import { useEffect, useState } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { testOpenRouterKey } from "@/core/llm";
import { DEFAULT_MODEL, DEMO_DAILY_BILLS, DEMO_DAILY_QUESTIONS, useConnection } from "@/lib/connection";
import { Sheet } from "./Sheet";
import { Button, cx } from "./ui";

type Tab = "byok" | "demo";

export function ConnectSheet() {
  const c = useConnection();
  const [tab, setTab] = useState<Tab>("byok");
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pass, setPass] = useState("");
  const [passBusy, setPassBusy] = useState(false);
  const [passErr, setPassErr] = useState<string | null>(null);

  useEffect(() => {
    if (!c.connectOpen) return;
    setTestMsg(null);
    setPassErr(null);
    if (c.conn.mode === "byok") {
      setTab("byok");
      setKey(c.conn.apiKey);
      setRemember(c.conn.remember);
    } else if (c.conn.mode === "demo") setTab("demo");
    else if (c.demoOpen) setTab("demo");
    else if (c.demoEnabled && !key) setTab("byok");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.connectOpen]);

  const demoVisible = c.demoEnabled !== false;

  const test = async () => {
    setTesting(true);
    setTestMsg(null);
    const r = await testOpenRouterKey(key.trim());
    setTesting(false);
    if (r.ok) {
      const credit = typeof r.limitRemaining === "number" ? ` · $${r.limitRemaining.toFixed(2)} credit left` : "";
      setTestMsg({ ok: true, text: `Key works${credit}.` });
    } else setTestMsg({ ok: false, text: r.error.message });
  };

  const saveKey = () => {
    if (!key.trim()) return;
    c.setByok(key.trim(), DEFAULT_MODEL, remember);
    c.closeConnect();
  };

  const checkPass = async () => {
    setPassBusy(true);
    setPassErr(null);
    try {
      const code = c.demoOpen ? "open" : pass.trim();
      const r = await fetch("/api/llm", { method: "POST", headers: { "content-type": "application/json", "x-demo-passcode": code }, body: JSON.stringify({ check: true }) });
      if (r.status === 401) setPassErr("That passcode isn't right.");
      else if (r.status === 503) setPassErr("Demo access is turned off on this deployment. Use your own key.");
      else if (!r.ok) setPassErr("Couldn't check the passcode. Try again.");
      else {
        c.setDemo(code);
        c.closeConnect();
      }
    } catch {
      setPassErr("You're offline. Reconnect to continue.");
    }
    setPassBusy(false);
  };

  const input = "w-full h-12 rounded-[12px] border border-line bg-surface-2 px-3.5 text-[15px] text-ink placeholder:text-ink-3 focus:border-ink-3";

  return (
    <Sheet open={c.connectOpen} onClose={c.closeConnect} title="Connect a model">
      {c.connectReason && <p className="text-ink-2 mb-4">{c.connectReason}</p>}
      {demoVisible && (
        <div role="tablist" aria-label="Connection type" className="grid grid-cols-2 p-1 rounded-[12px] bg-surface-2 mb-5">
          {(
            [
              ["byok", "Use my OpenRouter key"],
              ["demo", "Demo access"],
            ] as const
          ).map(([t, l]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cx("h-10 rounded-[10px] text-[14px] font-medium transition-colors", tab === t ? "bg-surface text-ink border border-line" : "text-ink-2 hover:text-ink")}
            >
              {l}
            </button>
          ))}
        </div>
      )}

      {tab === "byok" || !demoVisible ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveKey();
          }}
        >
          <div>
            <label htmlFor="or-key" className="block text-[14px] font-medium mb-1.5">
              OpenRouter API key
            </label>
            <div className="relative">
              <input
                id="or-key"
                data-autofocus
                type={show ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="sk-or-v1-…"
                className={cx(input, "pr-12 num text-[14px]")}
              />
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide key" : "Show key"} className="absolute right-1 top-1 w-10 h-10 grid place-items-center text-ink-2 hover:text-ink rounded-[10px]">
                {show ? <EyeOff size={18} strokeWidth={1.5} aria-hidden /> : <Eye size={18} strokeWidth={1.5} aria-hidden />}
              </button>
            </div>
            <p className="text-[13px] text-ink-3 mt-1.5">
              Your key stays in this browser and goes only to OpenRouter.{" "}
              <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="text-ink-2 underline underline-offset-2 hover:text-ink">
                Get a key at openrouter.ai/keys
              </a>
            </p>
          </div>
          <label className="flex items-center gap-3 min-h-11 cursor-pointer select-none">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-5 h-5 accent-[var(--ink)]" />
            <span>Remember on this device</span>
          </label>
          {testMsg && (
            <p role="status" className={cx("text-[14px] flex items-center gap-2", testMsg.ok ? "text-credit" : "text-alert")}>
              {testMsg.ok && <Check size={16} strokeWidth={2} aria-hidden />}
              {testMsg.text}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" disabled={!key.trim()}>
              Save and connect
            </Button>
            <Button type="button" variant="secondary" onClick={test} loading={testing} loadingText="Testing" disabled={!key.trim()}>
              Test key
            </Button>
            {c.conn.mode === "byok" && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  c.disconnect();
                  setKey("");
                  setTestMsg(null);
                }}
              >
                Forget key
              </Button>
            )}
          </div>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            checkPass();
          }}
        >
          <p className="text-ink-2">
            {c.demoOpen ? "Try it without a key. " : "For judges and visitors without a key. "}Demo access uses a small shared budget and allows {DEMO_DAILY_BILLS} bills and {DEMO_DAILY_QUESTIONS} questions a day in this browser.
          </p>
          {!c.demoOpen && (
          <div>
            <label htmlFor="demo-pass" className="block text-[14px] font-medium mb-1.5">
              Passcode
            </label>
            <input id="demo-pass" data-autofocus type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} className={input} />
          </div>
          )}
          {passErr && (
            <p role="alert" className="text-alert text-[14px]">
              {passErr}
            </p>
          )}
          {c.conn.mode === "demo" && (
            <p className="text-[14px] text-ink-2">
              Connected. <span className="num">{c.remaining.bills}</span> of {DEMO_DAILY_BILLS} bills, <span className="num">{c.remaining.questions}</span> of {DEMO_DAILY_QUESTIONS} questions left today.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={passBusy} loadingText="Checking" disabled={!c.demoOpen && !pass.trim()}>
              Use demo access
            </Button>
            {c.conn.mode === "demo" && (
              <Button type="button" variant="ghost" onClick={c.disconnect}>
                Disconnect
              </Button>
            )}
          </div>
        </form>
      )}
    </Sheet>
  );
}
