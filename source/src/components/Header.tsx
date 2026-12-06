"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Columns2, FolderInput, Code2, Info, KeyRound, Moon, MoreHorizontal, Sun, Trash2 } from "lucide-react";
import { useConnection } from "@/lib/connection";
import { clearAllData } from "@/lib/store";
import { Wordmark } from "./Wordmark";
import { useUi } from "./Providers";
import { cx, ease, ICON, useToast } from "./ui";

export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL ?? "https://github.com/";

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState("light");
  useEffect(() => setTheme(document.documentElement.dataset.theme ?? "light"), []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("billuminate.theme", next);
    } catch {}
    setTheme(next);
  };
  return [theme, toggle];
}

export function StatusChip() {
  const { conn, remaining, openConnect, ready } = useConnection();
  const label = !ready ? "" : conn.mode === "byok" ? "Own key" : conn.mode === "demo" ? `Demo · ${remaining.bills} ${remaining.bills === 1 ? "bill" : "bills"} left` : "Not connected";
  return (
    <button
      onClick={() => openConnect()}
      className={cx(
        "inline-flex items-center gap-2 h-9 pl-2.5 pr-3 rounded-full border text-[13px] font-medium transition-colors",
        conn.mode === "none" ? "border-line text-ink-2 hover:text-ink" : "border-line bg-surface text-ink",
      )}
      aria-label={`Connection: ${label}. Open connection settings`}
    >
      <span className={cx("w-2 h-2 rounded-full", conn.mode === "none" ? "bg-ink-3" : "bg-volt")} aria-hidden />
      <KeyRound size={16} strokeWidth={1.5} aria-hidden className="hidden sm:block" />
      <span className="max-w-[9.5rem] truncate">{label}</span>
    </button>
  );
}

export function Header({ back }: { back?: boolean }) {
  const router = useRouter();
  const [theme, toggle] = useTheme();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { openHow } = useUi();
  const toast = useToast();

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  const item = "flex w-full items-center gap-3 px-3 h-11 rounded-[10px] text-[15px] text-ink hover:bg-surface-2 text-left";

  return (
    <header className="sticky top-0 z-40 h-14 bg-bg border-b border-line">
      <div className="h-full mx-auto max-w-[1680px] px-4 sm:px-6 lg:px-8 flex items-center gap-2">
        {back && (
          <button onClick={() => (history.length > 1 ? router.back() : router.push("/"))} aria-label="Back" className="w-11 h-11 -ml-3 grid place-items-center rounded-full hover:bg-surface-2">
            <ArrowLeft {...ICON} aria-hidden />
          </button>
        )}
        <Link href="/" className="rounded-md py-2" aria-label="Billuminate home">
          <Wordmark />
        </Link>
        <div className="ml-auto flex items-center gap-1">
          <StatusChip />
          <button onClick={toggle} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} className="hidden sm:grid w-11 h-11 place-items-center rounded-full text-ink-2 hover:text-ink hover:bg-surface-2">
            {theme === "dark" ? <Sun {...ICON} aria-hidden /> : <Moon {...ICON} aria-hidden />}
          </button>
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenu((m) => !m)} aria-haspopup="menu" aria-expanded={menu} aria-label="More" className="w-11 h-11 grid place-items-center rounded-full text-ink-2 hover:text-ink hover:bg-surface-2">
              <MoreHorizontal {...ICON} aria-hidden />
            </button>
            <AnimatePresence>
              {menu && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12, ease }}
                  className="absolute right-0 top-12 w-60 rounded-[14px] border border-line bg-surface p-1.5 shadow-[var(--shadow-float)]"
                >
                  <Link role="menuitem" href="/batch" className={item} onClick={() => setMenu(false)}>
                    <FolderInput {...ICON} aria-hidden /> Batch: bills to CSV
                  </Link>
                  <Link role="menuitem" href="/compare" className={item} onClick={() => setMenu(false)}>
                    <Columns2 {...ICON} aria-hidden /> Compare two bills
                  </Link>
                  <button role="menuitem" className={item} onClick={() => (setMenu(false), openHow())}>
                    <Info {...ICON} aria-hidden /> How it works
                  </button>
                  <button role="menuitem" className={cx(item, "sm:hidden")} onClick={() => (setMenu(false), toggle())}>
                    {theme === "dark" ? <Sun {...ICON} aria-hidden /> : <Moon {...ICON} aria-hidden />} {theme === "dark" ? "Light theme" : "Dark theme"}
                  </button>
                  <a role="menuitem" href={REPO_URL} target="_blank" rel="noreferrer" className={item}>
                    <Code2 {...ICON} aria-hidden /> Source on GitHub
                  </a>
                  <div className="my-1 h-px bg-line" />
                  <button
                    role="menuitem"
                    className={cx(item, "text-alert")}
                    onClick={async () => {
                      setMenu(false);
                      if (!confirm("Delete every bill, chat and saved key from this browser?")) return;
                      await clearAllData();
                      toast("All data cleared from this browser.");
                      router.push("/");
                      setTimeout(() => location.reload(), 300);
                    }}
                  >
                    <Trash2 {...ICON} aria-hidden /> Clear all data
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
}
