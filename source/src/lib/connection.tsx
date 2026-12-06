"use client";
/**
 * Connection state: BYOK (browser -> OpenRouter) or Demo (browser -> /api/llm).
 * BYOK key lives in sessionStorage by default, localStorage only with "Remember on this device".
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppError } from "@/core/errors";
import { demoTransport, directTransport, type LlmClient } from "@/core/llm";

/** The app's fixed model. Visitors only bring a key; they cannot change the model. */
export const DEFAULT_MODEL = "openai/gpt-6-luna";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "";
export const DEMO_DAILY_BILLS = Number(process.env.NEXT_PUBLIC_DEMO_DAILY_BILLS ?? 5) || 5;
export const DEMO_DAILY_QUESTIONS = Number(process.env.NEXT_PUBLIC_DEMO_DAILY_QUESTIONS ?? 30) || 30;

const KEY = "billuminate.key";
const DEMO = "billuminate.demo";

export type Connection =
  | { mode: "none" }
  | { mode: "byok"; apiKey: string; model: string; answerModel?: string; remember: boolean }
  | { mode: "demo"; passcode: string };

interface Quota {
  bills: number;
  questions: number;
}

const today = () => new Date().toISOString().slice(0, 10);
const quotaKey = () => `billuminate.quota.${today()}`;

function readQuota(): Quota {
  try {
    return JSON.parse(localStorage.getItem(quotaKey()) ?? "") as Quota;
  } catch {
    return { bills: 0, questions: 0 };
  }
}

interface Ctx {
  conn: Connection;
  ready: boolean;
  demoEnabled: boolean | null;
  /** Demo needs no passcode on this deployment. */
  demoOpen: boolean;
  quota: Quota;
  connectOpen: boolean;
  openConnect: (reason?: string) => void;
  closeConnect: () => void;
  connectReason?: string;
  setByok: (apiKey: string, model: string, remember: boolean) => void;
  setDemo: (passcode: string) => void;
  disconnect: () => void;
  /** Returns a client or null. `use` debits the demo quota (bills | questions). */
  getClient: (use?: "bill" | "question") => LlmClient | null;
  remaining: { bills: number; questions: number };
}

const ConnectionContext = createContext<Ctx | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [conn, setConn] = useState<Connection>({ mode: "none" });
  const [ready, setReady] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState<boolean | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [quota, setQuota] = useState<Quota>({ bills: 0, questions: 0 });
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectReason, setConnectReason] = useState<string>();

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY);
      const demo = sessionStorage.getItem(DEMO);
      if (raw) {
        const j = JSON.parse(raw);
        if (j.apiKey) setConn({ mode: "byok", apiKey: j.apiKey, model: DEFAULT_MODEL, remember: Boolean(localStorage.getItem(KEY)) });
      } else if (demo) setConn({ mode: "demo", passcode: demo });
      setQuota(readQuota());
    } catch {}
    setReady(true);
    fetch("/api/llm", { method: "GET" })
      .then((r) => r.json())
      .then((j: { enabled?: boolean; open?: boolean }) => {
        setDemoEnabled(Boolean(j.enabled));
        setDemoOpen(Boolean(j.open));
        // Open demo: connect automatically so visitors never see a key prompt. A saved own key still wins.
        if (j.enabled && j.open) setConn((c) => (c.mode === "none" ? { mode: "demo", passcode: "open" } : c));
      })
      .catch(() => setDemoEnabled(false));
  }, []);

  const setByok = useCallback((apiKey: string, model: string, remember: boolean) => {
    const v = JSON.stringify({ apiKey, model });
    try {
      sessionStorage.removeItem(DEMO);
      sessionStorage.setItem(KEY, v);
      if (remember) localStorage.setItem(KEY, v);
      else localStorage.removeItem(KEY);
    } catch {}
    setConn({ mode: "byok", apiKey, model, remember });
  }, []);

  const setDemo = useCallback((passcode: string) => {
    try {
      sessionStorage.setItem(DEMO, passcode);
    } catch {}
    setConn({ mode: "demo", passcode });
  }, []);

  const disconnect = useCallback(() => {
    try {
      sessionStorage.removeItem(KEY);
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(DEMO);
    } catch {}
    setConn({ mode: "none" });
  }, []);

  const getClient = useCallback(
    (use?: "bill" | "question"): LlmClient | null => {
      if (conn.mode === "byok") {
        return {
          kind: "byok",
          transport: directTransport({ apiKey: conn.apiKey, appUrl: APP_URL || window.location.origin }),
          model: DEFAULT_MODEL,
          answerModel: conn.answerModel,
          timeoutMs: 90_000,
        };
      }
      if (conn.mode === "demo") {
        if (use) {
          const q = readQuota();
          if (use === "bill" && q.bills >= DEMO_DAILY_BILLS) throw new AppError("demo_quota");
          if (use === "question" && q.questions >= DEMO_DAILY_QUESTIONS) throw new AppError("demo_quota");
          const next = { ...q, [use === "bill" ? "bills" : "questions"]: q[use === "bill" ? "bills" : "questions"] + 1 };
          try {
            localStorage.setItem(quotaKey(), JSON.stringify(next));
          } catch {}
          setQuota(next);
        }
        return {
          kind: "demo",
          transport: demoTransport({ passcode: conn.passcode }),
          model: DEFAULT_MODEL || "demo",
          timeoutMs: 90_000,
        };
      }
      return null;
    },
    [conn],
  );

  const value = useMemo<Ctx>(
    () => ({
      conn,
      ready,
      demoEnabled,
      demoOpen,
      quota,
      connectOpen,
      connectReason,
      openConnect: (reason?: string) => {
        setConnectReason(reason);
        setConnectOpen(true);
      },
      closeConnect: () => setConnectOpen(false),
      setByok,
      setDemo,
      disconnect,
      getClient,
      remaining: { bills: Math.max(0, DEMO_DAILY_BILLS - quota.bills), questions: Math.max(0, DEMO_DAILY_QUESTIONS - quota.questions) },
    }),
    [conn, ready, demoEnabled, demoOpen, quota, connectOpen, connectReason, setByok, setDemo, disconnect, getClient],
  );

  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection(): Ctx {
  const c = useContext(ConnectionContext);
  if (!c) throw new Error("useConnection outside ConnectionProvider");
  return c;
}
