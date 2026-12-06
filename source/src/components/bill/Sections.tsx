"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { animate, motion, useInView, useReducedMotion } from "motion/react";
import { ArrowRight, Check, ChevronDown, CircleAlert, CircleMinus, Copy, Download } from "lucide-react";
import { FIELD_LABEL, nullReason } from "@/core/context";
import { CHARGE_TYPE_LABEL, TAX_TYPE_LABEL } from "@/core/metrics";
import { type BillFacts, type Level1, LEVEL1_KEYS, level1ToJson } from "@/core/schema";
import { checkSummary } from "@/core/validate";
import { glossaryFor, GLOSSARY } from "@/lib/glossary";
import { daysBetween, formatAmount, formatDate, formatMonth, formatNumber, pkr } from "@/lib/format";
import { Card, Chip, cx, ease, Explainer, Money, SectionTitle, useToast } from "../ui";

export const PROVIDER_NAME: Record<string, string> = { KE: "K-Electric", LESCO: "LESCO", IESCO: "IESCO" };

/* ---------- Tap-to-source popover ---------- */
export function Sourced({ label, printed, children, className, sourceId }: { label: string; printed: string; children: ReactNode; className?: string; sourceId?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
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
    <span ref={ref} className={cx("relative inline-block", className)} data-source={sourceId}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        className="rounded-[6px] hover:bg-[var(--volt-wash)] decoration-dotted decoration-ink-3 underline-offset-4 hover:underline text-inherit"
      >
        {children}
      </button>
      {open && (
        <motion.span
          id={id}
          role="tooltip"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.12, ease }}
          className="absolute z-30 right-0 top-full mt-1 whitespace-nowrap rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px] text-ink-2 font-sans font-normal shadow-[var(--shadow-float)]"
        >
          From the bill: <span className="text-ink font-medium">{label}</span> — <span className="num text-ink">{printed}</span>
        </motion.span>
      )}
    </span>
  );
}

const printed = (n: number | null) => (n === null ? "not printed" : `${n < 0 ? "-" : ""}${formatAmount(n)}`);

/** Card with a title, or just the content when it sits inside a fold-away section. */
function Wrap({ bare, id, title, children }: { bare?: boolean; id: string; title: string; children: ReactNode }) {
  if (bare) return <div>{children}</div>;
  return (
    <Card className="p-5 sm:p-6" aria-labelledby={id}>
      <SectionTitle id={id}>{title}</SectionTitle>
      {children}
    </Card>
  );
}

/* ---------- 1. Hero ---------- */
export function Hero({ facts }: { facts: BillFacts }) {
  const l = facts.level1;
  const pay = l.payable_within_due_date;
  const late = l.payable_after_due_date;
  const diff = late !== null && pay !== null ? Math.round((late - pay) * 100) / 100 : null;
  return (
    <Card className="p-5 sm:p-7" aria-labelledby="hero-amount">
      <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink-2">
        <span className="inline-flex items-center h-7 px-2.5 rounded-full border border-line font-semibold text-ink text-[13px]">{l.provider ? PROVIDER_NAME[l.provider] : "Electricity bill"}</span>
        <span>{l.bill_month ? formatMonth(l.bill_month) : "Bill month not shown"}</span>
      </div>
      <h1 id="hero-amount" className="mt-4 display font-semibold text-[34px] sm:text-[40px] xl:text-[56px] leading-[1.1]">
        {pay !== null ? (
          <>
            Pay{" "}
            <Sourced label="Payable within due date" printed={printed(pay)} sourceId="field:payable_within_due_date">
              <span className="num highlight highlight-draw text-[#14161a]">PKR {formatAmount(pay)}</span>
            </Sourced>
          </>
        ) : (
          <span className="text-ink-2">The amount payable isn't shown</span>
        )}
      </h1>
      <p className="mt-2 text-[17px] sm:text-[20px]" data-source="field:due_date">
        {l.due_date ? (
          <>
            by <span className="font-semibold">{formatDate(l.due_date, { weekday: true })}</span>
          </>
        ) : (
          <span className="text-ink-2">The due date isn't shown on the bill; it may be covered or unreadable.</span>
        )}
      </p>
      {late !== null && (
        <p className="mt-3 text-[15px] text-alert" data-source="field:payable_after_due_date">
          After due date: <Money value={late} plain /> {diff !== null && diff > 0 && <span className="num">(+PKR {formatAmount(diff)})</span>}
        </p>
      )}
      {l.arrears !== null && l.arrears !== 0 && (
        <div className="mt-3" data-source="field:arrears">
          <Chip tone={l.arrears < 0 ? "credit" : "neutral"}>
            {l.arrears > 0 ? (
              <>
                Includes <span className="num">PKR {formatAmount(l.arrears)}</span> from earlier bills
              </>
            ) : (
              <>
                Includes a credit of <span className="num">PKR {formatAmount(l.arrears)}</span>
              </>
            )}
          </Chip>
        </div>
      )}
    </Card>
  );
}

/* ---------- MeterNumber: digits roll like a mechanical meter ---------- */
export function MeterNumber({ value, className }: { value: number; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const [shown, setShown] = useState(reduce ? value : 0);
  const decimals = Number.isInteger(value) ? 0 : 2;
  useEffect(() => {
    if (reduce || !inView) {
      if (reduce) setShown(value);
      return;
    }
    const c = animate(0, value, { duration: 1.1, ease: [0.2, 0.8, 0.2, 1], onUpdate: (v) => setShown(v) });
    return () => c.stop();
  }, [value, inView, reduce]);
  const text = shown.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <span ref={ref} className={cx("num tabular-nums", className)} aria-label={value.toLocaleString("en-US")}>
      <span aria-hidden>{text}</span>
    </span>
  );
}

/* ---------- 2. Stat tiles ---------- */
export function StatTiles({ facts }: { facts: BillFacts }) {
  const l = facts.level1;
  const tile = "rounded-[16px] border border-line bg-surface p-4 min-h-[112px] flex flex-col";
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      <div className={tile} data-source="field:units_consumed">
        <span className="text-[13px] text-ink-2 inline-flex items-center gap-0.5">
          Units used <Explainer {...GLOSSARY.units} />
        </span>
        {l.units_consumed !== null ? (
          <span className="mt-auto text-[28px] font-semibold leading-none">
            <MeterNumber value={l.units_consumed} />
            <span className="text-[15px] font-normal text-ink-2 ml-1.5">units</span>
          </span>
        ) : (
          <span className="mt-auto text-ink-3 text-[14px]">Not on bill</span>
        )}
      </div>
      <div className={tile} data-source="field:current_bill">
        <span className="text-[13px] text-ink-2">This month&apos;s bill</span>
        {l.current_bill !== null ? (
          <Sourced label="Current bill" printed={printed(l.current_bill)} className="mt-auto">
            <span className="num text-[22px] font-semibold leading-none">
              <span className="text-[14px] font-normal text-ink-2 mr-1">PKR</span>
              {formatAmount(l.current_bill)}
            </span>
          </Sourced>
        ) : (
          <span className="mt-auto text-ink-3 text-[14px]">Not on bill</span>
        )}
      </div>
      <div className={cx(tile, "col-span-2 sm:col-span-1")} data-source="field:tariff">
        <span className="text-[13px] text-ink-2 inline-flex items-center gap-0.5">
          Tariff <Explainer {...GLOSSARY.tariff} />
        </span>
        <span className="mt-auto">
          <span className="num text-[20px] font-semibold block leading-tight break-all">{l.tariff ?? <span className="text-ink-3 text-[14px] font-sans font-normal">Not on bill</span>}</span>
          <span className="text-[13px] text-ink-2 flex flex-wrap items-center gap-x-1" data-source="field:sanctioned_load_kw">
            <span className="whitespace-nowrap">
              {l.sanctioned_load_kw !== null ? (
                <>
                  <span className="num">{formatNumber(l.sanctioned_load_kw)}&nbsp;kW</span> sanctioned load
                </>
              ) : (
                "Sanctioned load not shown"
              )}
            </span>
            <Explainer {...GLOSSARY.sanctioned_load} />
          </span>
        </span>
      </div>
    </div>
  );
}

/* ---------- 3. Where the money goes ---------- */
export function StackedBar({ charges, taxes }: { charges: number; taxes: number }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const total = charges + taxes;
  if (total <= 0) return null;
  const cp = (charges / total) * 100;
  const tp = 100 - cp;
  return (
    <div ref={ref}>
      <div className="flex h-6 w-full gap-[2px]" role="img" aria-label={`Charges ${cp.toFixed(1)} percent, taxes ${tp.toFixed(1)} percent`}>
        {[
          { w: cp, cls: "bg-ink rounded-l-[4px]", key: "c" },
          { w: tp, cls: "bg-volt rounded-r-[4px]", key: "t" },
        ].map((s, i) => (
          <motion.div
            key={s.key}
            className={cx("h-full origin-left", s.cls)}
            style={{ width: `${s.w}%` }}
            initial={reduce ? { opacity: 0 } : { scaleX: 0 }}
            animate={inView ? (reduce ? { opacity: 1 } : { scaleX: 1 }) : undefined}
            transition={{ duration: reduce ? 0.2 : 0.7, delay: reduce ? 0 : i * 0.25, ease }}
          />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-[14px]">
        <div className="flex items-start gap-2">
          <span className="mt-1.5 w-2.5 h-2.5 rounded-[3px] bg-ink shrink-0" aria-hidden />
          <span>
            <span className="font-medium">Charges</span> <span className="num text-ink-2">{cp.toFixed(1)}%</span>
            <span className="block num text-ink-2">PKR {formatAmount(charges)}</span>
          </span>
        </div>
        <div className="flex items-start gap-2">
          <span className="mt-1.5 w-2.5 h-2.5 rounded-[3px] bg-volt shrink-0 ring-1 ring-[var(--volt-ink)]/30" aria-hidden />
          <span>
            <span className="font-medium">Taxes</span> <span className="num text-ink-2">{tp.toFixed(1)}%</span>
            <span className="block num text-ink-2">PKR {formatAmount(taxes)}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export interface LineTap {
  label: string;
  amount: number;
  kind: "charge" | "tax";
  type: string;
}

function LineTable({
  title,
  rows,
  subtotal,
  subtotalLabel,
  onTap,
  kind,
  emptyText,
}: {
  title: string;
  rows: { label: string; type: string; typeLabel: string; amount: number; sourceId: string }[];
  subtotal: number | null;
  subtotalLabel: string;
  onTap: (l: LineTap) => void;
  kind: "charge" | "tax";
  emptyText: string;
}) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold mb-1">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-[14px] text-ink-3 py-2">{emptyText}</p>
      ) : (
        <table className="w-full text-[15px]">
          <caption className="sr-only">{title}: tap a line for a plain explanation</caption>
          <thead className="sr-only">
            <tr>
              <th>Line</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const g = glossaryFor(r.label, r.type);
              return (
                <tr key={r.sourceId} data-source={r.sourceId} className="border-b border-line last:border-b-0 group">
                  <td className="py-0">
                    <button
                      onClick={() => onTap({ label: r.label, amount: r.amount, kind, type: r.type })}
                      className="w-full text-left py-2.5 pr-2 min-h-11 flex flex-col"
                      aria-label={`${r.label}, ${pkr(r.amount)}. Explain this line`}
                    >
                      <span className="group-hover:underline underline-offset-4 decoration-ink-3">{r.label}</span>
                      <span className="text-[12px] text-ink-3">{g?.term && g.term.toLowerCase() !== r.label.toLowerCase() ? g.term : r.typeLabel}</span>
                    </button>
                  </td>
                  <td className="py-2.5 text-right align-middle whitespace-nowrap">
                    <Money value={r.amount} className="text-[15px]" />
                  </td>
                </tr>
              );
            })}
          </tbody>
          {subtotal !== null && (
            <tfoot>
              <tr className="border-t-2 border-ink">
                <td className="py-2.5 font-semibold">{subtotalLabel}</td>
                <td className="py-2.5 text-right font-semibold whitespace-nowrap">
                  <Money value={subtotal} />
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      )}
    </div>
  );
}

export function MoneyBreakdown({ facts, onTap, bare, noBar }: { facts: BillFacts; onTap: (l: LineTap) => void; bare?: boolean; noBar?: boolean }) {
  const l = facts.level1;
  const sumC = l.charges.reduce((s, c) => s + c.amount, 0);
  const sumT = l.taxes.reduce((s, t) => s + t.amount, 0);
  const charges = l.total_charges ?? (l.charges.length ? sumC : null);
  const taxes = l.total_taxes ?? (l.taxes.length ? sumT : null);
  const taxRows = facts.taxesCombined
    ? l.total_taxes !== null
      ? [{ label: "Taxes (combined on bill)", type: "other_tax", typeLabel: "Combined", amount: l.total_taxes, sourceId: "field:total_taxes" }]
      : []
    : l.taxes.map((t, i) => ({ label: facts.labels.taxes[i] || TAX_TYPE_LABEL[t.type], type: t.type, typeLabel: TAX_TYPE_LABEL[t.type], amount: t.amount, sourceId: `tax:${i}` }));
  return (
    <Wrap bare={bare} id="money-h" title="Where the money goes">
      {noBar ? null : charges !== null && taxes !== null && charges > 0 && taxes >= 0 ? (
        <StackedBar charges={charges} taxes={taxes} />
      ) : (
        <p className="text-[14px] text-ink-2">The bill doesn&apos;t print both subtotals, so the split isn&apos;t shown.</p>
      )}
      <div className={cx(!noBar && "mt-6", "grid gap-6 md:grid-cols-2 lg:grid-cols-1 min-[1100px]:max-[1439px]:grid-cols-2 min-[1760px]:grid-cols-2")}>
        <LineTable
          title="Charges"
          kind="charge"
          rows={l.charges.map((c, i) => ({ label: facts.labels.charges[i] || CHARGE_TYPE_LABEL[c.type], type: c.type, typeLabel: CHARGE_TYPE_LABEL[c.type], amount: c.amount, sourceId: `charge:${i}` }))}
          subtotal={l.total_charges}
          subtotalLabel="Total charges"
          onTap={onTap}
          emptyText="No charge lines were printed or readable."
        />
        <LineTable
          title="Taxes"
          kind="tax"
          rows={taxRows}
          subtotal={facts.taxesCombined ? null : l.total_taxes}
          subtotalLabel="Total taxes"
          onTap={onTap}
          emptyText="No tax lines were printed or readable."
        />
      </div>
    </Wrap>
  );
}

/* ---------- 5. Meter and dates ---------- */
export function MeterDates({ facts, bare }: { facts: BillFacts; bare?: boolean }) {
  const l = facts.level1;
  const diff = l.current_reading !== null && l.previous_reading !== null ? Math.round((l.current_reading - l.previous_reading) * 100) / 100 : null;
  const steps = [
    { key: "reading_date" as const, label: "Reading", date: l.reading_date },
    { key: "issue_date" as const, label: "Issued", date: l.issue_date },
    { key: "due_date" as const, label: "Due", date: l.due_date },
  ];
  return (
    <Wrap bare={bare} id="meter-h" title="Meter and dates">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-source="field:current_reading">
        <div>
          <span className="block text-[13px] text-ink-2">Previous</span>
          <span className="num text-[22px] font-semibold">{l.previous_reading !== null ? formatNumber(l.previous_reading) : <span className="text-ink-3 text-[15px] font-sans font-normal">Not on bill</span>}</span>
        </div>
        <ArrowRight size={20} strokeWidth={1.5} className="text-ink-3 mt-4" aria-label="to" />
        <div>
          <span className="block text-[13px] text-ink-2">Current</span>
          <span className="num text-[22px] font-semibold">{l.current_reading !== null ? formatNumber(l.current_reading) : <span className="text-ink-3 text-[15px] font-sans font-normal">Not on bill</span>}</span>
        </div>
        {diff !== null && (
          <span className="mt-4 ml-auto text-[14px] text-ink-2">
            Difference <span className="num text-ink font-medium">{formatNumber(diff)}</span>
            {facts.multiplyingFactor && facts.multiplyingFactor !== 1 ? (
              <span className="inline-flex items-center">
                &nbsp;× MF <span className="num">&nbsp;{facts.multiplyingFactor}</span>
                <Explainer {...GLOSSARY.mf} />
              </span>
            ) : null}
          </span>
        )}
      </div>

      <ol className="mt-6 grid grid-cols-3 relative" aria-label="Bill timeline">
        <span className="absolute left-[16.66%] right-[16.66%] top-[7px] h-px bg-line" aria-hidden />
        {steps.map((s, i) => {
          const next = steps[i + 1];
          const gap = s.date && next?.date ? daysBetween(s.date, next.date) : null;
          return (
            <li key={s.key} className="relative text-center" data-source={`field:${s.key}`}>
              <span className={cx("relative z-10 mx-auto block w-[15px] h-[15px] rounded-full border-2", s.key === "due_date" ? "bg-volt border-volt" : "bg-surface border-ink-3")} aria-hidden />
              <span className="block mt-2 text-[13px] text-ink-2">{s.label}</span>
              <span className="block text-[14px] font-medium">{s.date ? formatDate(s.date, { year: false }) : <span className="text-ink-3 font-normal">Not shown</span>}</span>
              {gap !== null && (
                <span className="absolute left-full -translate-x-1/2 top-[-20px] text-[12px] text-ink-3 num whitespace-nowrap">
                  {gap} {Math.abs(gap) === 1 ? "day" : "days"}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </Wrap>
  );
}

/* ---------- 6. Checks ---------- */
export function CheckList({ facts, bare }: { facts: BillFacts; bare?: boolean }) {
  const s = checkSummary(facts.checks);
  const [open, setOpen] = useState(Boolean(bare));
  return (
    <Card className={cx("p-0 overflow-hidden", bare && "border-0 bg-transparent rounded-none")} aria-labelledby="checks-h">
      <button hidden={bare} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="checks-list" className="w-full flex items-center gap-3 p-5 sm:px-6 text-left hover:bg-surface-2">
        {s.failed ? <CircleAlert size={22} strokeWidth={1.5} className="text-alert shrink-0" aria-hidden /> : <Check size={22} strokeWidth={2} className="text-credit shrink-0" aria-hidden />}
        <span className="flex-1">
          <span id="checks-h" className="block font-semibold">
            {s.applicable ? `${s.passed} of ${s.applicable} checks passed` : "No checks could run"}
          </span>
          <span className="block text-[13px] text-ink-2">We check that the bill adds up. Values are never changed.</span>
        </span>
        <ChevronDown size={20} strokeWidth={1.5} className={cx("transition-transform duration-200 text-ink-2", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ul id="checks-list" className={cx("divide-y divide-[var(--line)]", !bare && "border-t border-line", bare && "-mx-5 sm:-mx-6")}>
          {facts.checks.map((c) => (
            <li key={c.id} className="flex gap-3 px-5 sm:px-6 py-3">
              {c.status === "pass" ? (
                <Check size={18} strokeWidth={2} className="text-credit mt-0.5 shrink-0" aria-label="Passed" />
              ) : c.status === "fail" ? (
                <CircleAlert size={18} strokeWidth={1.5} className="text-alert mt-0.5 shrink-0" aria-label="Failed" />
              ) : (
                <CircleMinus size={18} strokeWidth={1.5} className="text-ink-3 mt-0.5 shrink-0" aria-label="Skipped" />
              )}
              <div className="min-w-0">
                <p className={cx("font-medium", c.status === "fail" && "text-alert", c.status === "skipped" && "text-ink-2")}>
                  {c.title} <span className="text-[12px] font-normal text-ink-3">{c.status === "pass" ? "passed" : c.status === "fail" ? "failed" : "skipped"}</span>
                </p>
                <p className="text-[13px] text-ink-2 num-inline">{c.detail}</p>
                {c.status === "fail" && <p className="text-[13px] text-alert mt-0.5">This may be a reading error or the bill itself.</p>}
              </div>
            </li>
          ))}
          {facts.reread && (
            <li className="px-5 sm:px-6 py-3 text-[13px] text-ink-2">
              {facts.reread.accepted.length
                ? `Some fields were read a second time and the new reading made the numbers add up: ${facts.reread.accepted.join(", ")}.`
                : `Suspect fields were read a second time; the first reading was kept.`}
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

/* ---------- 7. All details ---------- */
function fieldValue(k: keyof Level1, v: Level1[keyof Level1]): ReactNode {
  if (v === null) return null;
  if (Array.isArray(v)) return `${v.length} ${v.length === 1 ? "line" : "lines"}`;
  if (typeof v === "number") {
    if (["previous_reading", "current_reading", "units_consumed", "sanctioned_load_kw"].includes(k)) return formatNumber(v);
    return pkr(v);
  }
  if (k.endsWith("_date")) return formatDate(v as string, { weekday: true });
  if (k === "bill_month") return formatMonth(v as string);
  return String(v);
}

function JsonView({ value }: { value: unknown }) {
  const json = JSON.stringify(value, null, 2);
  const parts = json.split(/("(?:[^"\\]|\\.)*"(?:\s*:)?|-?\d+(?:\.\d+)?|true|false|null)/g);
  return (
    <pre className="num text-[12.5px] leading-relaxed overflow-x-auto scroll-thin p-4 rounded-[12px] bg-surface-2 border border-line">
      {parts.map((p, i) =>
        /^".*":$/.test(p.replace(/\s/g, "")) ? (
          <span key={i} className="text-ink-2">{p}</span>
        ) : /^"/.test(p) ? (
          <span key={i} className="text-credit">{p}</span>
        ) : /^-?\d/.test(p) ? (
          <span key={i} className="text-volt-ink">{p}</span>
        ) : /^(true|false|null)$/.test(p) ? (
          <span key={i} className="text-alert">{p}</span>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </pre>
  );
}

export function AllDetails({ facts, bare }: { facts: BillFacts; bare?: boolean }) {
  const [raw, setRaw] = useState(false);
  const toast = useToast();
  const json = level1ToJson(facts.level1);
  return (
    <details open={bare || undefined} className={cx("group", !bare && "rounded-[16px] border border-line bg-surface")}>
      <summary hidden={bare} className="cursor-pointer list-none flex items-center gap-3 p-5 sm:px-6 hover:bg-surface-2 rounded-[16px]">
        <span className="flex-1 font-semibold">All details</span>
        <span className="text-[13px] text-ink-2 hidden sm:inline">Every extracted field</span>
        <ChevronDown size={20} strokeWidth={1.5} className="transition-transform duration-200 group-open:rotate-180 text-ink-2" aria-hidden />
      </summary>
      <div className={bare ? "" : "px-5 sm:px-6 pb-6"}>
        <div className="flex flex-wrap gap-2 mb-4">
          <Chip
            tone="outline"
            onClick={() => {
              navigator.clipboard.writeText(json).then(() => toast("JSON copied."));
            }}
          >
            <Copy size={14} strokeWidth={1.5} aria-hidden /> Copy JSON
          </Chip>
          <Chip
            tone="outline"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(new Blob([JSON.stringify(facts.level1, null, 2)], { type: "application/json" }));
              a.download = `${facts.fileName.replace(/\.[^.]+$/, "")}.level1.json`;
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            <Download size={14} strokeWidth={1.5} aria-hidden /> Download JSON
          </Chip>
          <Chip tone={raw ? "volt" : "outline"} onClick={() => setRaw((r) => !r)}>
            {raw ? "Show fields" : "Raw JSON"}
          </Chip>
        </div>
        {raw ? (
          <JsonView value={facts.level1} />
        ) : (
          <dl className="grid sm:grid-cols-2 gap-x-6">
            {LEVEL1_KEYS.map((k) => {
              const v = facts.level1[k];
              const shown = fieldValue(k, v);
              return (
                <div key={k} className="py-2.5 border-b border-line flex justify-between gap-3" data-source={`field:${k}`}>
                  <dt className="text-ink-2 text-[14px]">{FIELD_LABEL[k]}</dt>
                  <dd className={cx("text-right text-[14px]", shown === null ? "text-ink-3" : "num")}>
                    {shown ?? (
                      <span title={nullReason(facts, k)}>
                        Not on bill <span className="block text-[12px]">{nullReason(facts, k)}</span>
                      </span>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
        {facts.otherPrinted.length > 0 && (
          <div className="mt-5">
            <h3 className="text-[15px] font-semibold mb-1">Also printed on the bill</h3>
            <dl className="grid sm:grid-cols-2 gap-x-6">
              {facts.otherPrinted.map((o, i) => (
                <div key={i} className="py-2 border-b border-line flex justify-between gap-3 text-[14px]">
                  <dt className="text-ink-2">{o.label}</dt>
                  <dd className="num text-right">{o.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <p className="mt-4 text-[12px] text-ink-3">
          Read by <span className="num">{facts.model}</span>
          {facts.votes > 1 ? ` with ${facts.votes} passes` : ""} on {new Date(facts.extractedAt).toLocaleString()}.
        </p>
      </div>
    </details>
  );
}
