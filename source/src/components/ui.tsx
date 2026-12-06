"use client";
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, CircleHelp, Loader2, X } from "lucide-react";
import { formatAmount } from "@/lib/format";

export const ICON = { size: 20, strokeWidth: 1.5 } as const;
export const ease = [0.2, 0.8, 0.2, 1] as const;

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

/* ---------- Button ---------- */
type Variant = "primary" | "secondary" | "ghost" | "volt";
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  loadingText?: string;
  icon?: ReactNode;
}
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = "primary", size = "md", loading, loadingText, icon, className, children, disabled, ...rest },
  ref,
) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-[12px] font-medium select-none transition-[background-color,border-color,color,transform] duration-[120ms] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";
  const sizes = { sm: "h-9 px-3 text-[14px]", md: "h-11 px-4 text-[15px]", lg: "h-12 px-5 text-[16px]" };
  const variants: Record<Variant, string> = {
    primary: "bg-ink text-bg hover:opacity-90",
    secondary: "border border-line bg-surface text-ink hover:bg-surface-2",
    ghost: "text-ink-2 hover:text-ink hover:bg-surface-2",
    volt: "bg-volt text-[#14161a] hover:brightness-95",
  };
  return (
    <button ref={ref} className={cx(base, sizes[size], variants[variant], className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 {...ICON} className="animate-spin" aria-hidden /> : icon}
      {loading && loadingText ? loadingText : children}
    </button>
  );
});

/* ---------- Chip ---------- */
export function Chip({
  children,
  tone = "neutral",
  className,
  onClick,
  title,
}: {
  children: ReactNode;
  tone?: "neutral" | "volt" | "credit" | "alert" | "outline";
  className?: string;
  onClick?: () => void;
  title?: string;
}) {
  const tones = {
    neutral: "bg-surface-2 text-ink-2",
    volt: "bg-[var(--volt-wash)] text-volt-ink",
    credit: "bg-[color-mix(in_srgb,var(--credit)_12%,transparent)] text-credit",
    alert: "bg-[color-mix(in_srgb,var(--alert)_12%,transparent)] text-alert",
    outline: "border border-line text-ink-2 hover:text-ink hover:border-ink-3",
  };
  const cls = cx("inline-flex items-center gap-1.5 rounded-full px-3 h-8 text-[13px] font-medium", tones[tone], className);
  return onClick ? (
    <button type="button" className={cx(cls, "min-h-[32px]")} onClick={onClick} title={title}>
      {children}
    </button>
  ) : (
    <span className={cls} title={title}>
      {children}
    </span>
  );
}

/* ---------- Money ---------- */
export function Money({ value, className, showCredit = true, plain }: { value: number | null; className?: string; showCredit?: boolean; plain?: boolean }) {
  if (value === null) return <span className={cx("text-ink-3", className)}>—</span>;
  const neg = value < 0;
  return (
    <span className={cx("num", neg && !plain && "text-credit", className)}>
      {neg ? "-" : ""}PKR {formatAmount(value)}
      {neg && showCredit && <span className="font-sans text-[0.8em] ml-1">credit</span>}
    </span>
  );
}

/* ---------- Skeleton ---------- */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} aria-hidden />;
}

/* ---------- Explainer "?" ---------- */
export function Explainer({ term, text, className }: { term: string; text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <span ref={ref} className={cx("relative inline-flex align-middle", className)}>
      <button
        type="button"
        aria-label={`What is ${term}?`}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="inline-grid place-items-center w-7 h-7 -my-1 rounded-full text-ink-3 hover:text-ink hover:bg-surface-2"
      >
        <CircleHelp size={16} strokeWidth={1.5} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease }}
            className="absolute z-40 left-1/2 -translate-x-1/2 top-8 w-64 rounded-[12px] border border-line bg-surface p-3 text-[13px] leading-snug text-ink-2 font-normal text-left shadow-[var(--shadow-float)]"
          >
            <span className="block font-semibold text-ink mb-0.5">{term}</span>
            {text}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/* ---------- ErrorPanel ---------- */
export function ErrorPanel({
  title,
  message,
  actionLabel,
  onAction,
  secondary,
  className,
  detail,
}: {
  detail?: string;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  secondary?: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className={cx("rounded-[16px] border border-line bg-surface p-4 sm:p-5 flex gap-3", className)}>
      <AlertTriangle {...ICON} className="text-alert shrink-0 mt-0.5" aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        <p className="text-ink-2">{message}</p>
        {detail && (
          <details className="mt-1 text-[12px] text-ink-3">
            <summary className="cursor-pointer">Technical details</summary>
            <p className="num break-all mt-1">{detail.slice(0, 400)}</p>
          </details>
        )}
        {(actionLabel || secondary) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {actionLabel && (
              <Button size="sm" onClick={onAction}>
                {actionLabel}
              </Button>
            )}
            {secondary}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- EmptyState ---------- */
export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[16px] border border-dashed border-line p-6 text-left">
      {icon && <div className="text-ink-3 mb-2">{icon}</div>}
      <p className="font-medium">{title}</p>
      {children && <div className="text-ink-2 text-[14px] mt-1">{children}</div>}
    </div>
  );
}

/* ---------- Card / Section ---------- */
export function Card({ children, className, id, as: As = "section", ...rest }: { children: ReactNode; className?: string; id?: string; as?: "section" | "div" | "article"; "aria-labelledby"?: string }) {
  return (
    <As id={id} className={cx("rounded-[16px] border border-line bg-surface", className)} {...rest}>
      {children}
    </As>
  );
}

export function SectionTitle({ id, children, right }: { id?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 id={id} className="text-[17px] font-semibold">
        {children}
      </h2>
      {right}
    </div>
  );
}

/* ---------- Toast ---------- */
interface ToastItem {
  id: number;
  text: string;
  tone: "neutral" | "alert";
  action?: { label: string; onClick: () => void };
}
const ToastCtx = createContext<{ toast: (text: string, opts?: { tone?: "neutral" | "alert"; action?: ToastItem["action"] }) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback((text: string, opts: { tone?: "neutral" | "alert"; action?: ToastItem["action"] } = {}) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { id, text, tone: opts.tone ?? "neutral", action: opts.action }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div aria-live="polite" className="fixed z-[70] bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 w-[min(92vw,420px)] pointer-events-none">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2, ease }}
              className="pointer-events-auto w-full rounded-[12px] bg-ink text-bg px-4 py-3 text-[14px] flex items-center gap-3 shadow-[var(--shadow-float)]"
            >
              {t.tone === "alert" && <AlertTriangle size={18} strokeWidth={1.5} className="text-volt shrink-0" aria-hidden />}
              <span className="flex-1">{t.text}</span>
              {t.action && (
                <button className="font-semibold text-volt" onClick={t.action.onClick}>
                  {t.action.label}
                </button>
              )}
              <button aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))} className="opacity-70 hover:opacity-100">
                <X size={16} strokeWidth={1.5} aria-hidden />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error("useToast outside ToastProvider");
  return c.toast;
}
