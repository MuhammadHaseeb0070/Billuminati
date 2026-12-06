"use client";
/**
 * The read bill as one statement, in the same order on every bill (see docs/superpowers/specs/2026-12-05-bill-statement-design.md).
 * Colour rules: volt = what you pay / this bill; alert = money lost or owed, or a sum that fails;
 * credit green = money in your favour, or a sum that passes; ink-3 = "Not on this bill". Nothing else is coloured.
 */
import dynamic from "next/dynamic";
import { useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleAlert, MessageCircle } from "lucide-react";
import type { BillFacts } from "@/core/schema";
import { checkSummary } from "@/core/validate";
import { formatAmount, formatDate } from "@/lib/format";
import { insights } from "@/core/insights";
import { freshChecks, glanceTiles, moneySplit, payInfo, usageSentence, type Part, type Tile } from "@/lib/summary";
import { suggestions } from "../chat/ChatPanel";
import { cx, Skeleton } from "../ui";
import { AllDetails, CheckList, MoneyBreakdown, PROVIDER_NAME, type LineTap } from "./Sections";

const HistoryChart = dynamic(() => import("./HistoryChart"), { ssr: false, loading: () => <Skeleton className="h-[220px] w-full" /> });

const rs = (n: number) => `PKR ${formatAmount(n)}`;
const NOT_ON_BILL = "Not on this bill";

/** One section of the sheet. Sections are divided by a hairline, not boxed, so the sheet reads top to bottom. */
function Block({ id, title, note, children }: { id: string; title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={title ? `${id}-h` : undefined} className="px-5 sm:px-7 py-6 sm:py-7 border-t border-line first:border-t-0">
      {title && (
        <h2 id={`${id}-h`} className="text-[18px] font-semibold leading-tight">
          {title}
        </h2>
      )}
      {note && <p className="mt-1 text-[14px] text-ink-2">{note}</p>}
      <div className={cx(title && "mt-4")}>{children}</div>
    </section>
  );
}

/** A quiet "show more" control. Same look everywhere so people learn it once. */
function Reveal({ label, openLabel, children }: { label: string; openLabel: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="-ml-2 px-2 min-h-11 inline-flex items-center gap-1.5 rounded-[10px] text-[14px] font-medium text-ink hover:bg-surface-2">
        {open ? openLabel : label}
        <ChevronDown size={16} strokeWidth={1.75} className={cx("transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

const netMetering = (f: BillFacts) => f.otherPrinted.some((o) => /net.?meter|solar/i.test(`${o.label} ${o.value}`));

/* ---------- 1. Pay: the one thing to act on ---------- */
function PayBlock({ facts }: { facts: BillFacts }) {
  const l = facts.level1;
  const p = payInfo(facts);
  const company = l.provider ? PROVIDER_NAME[l.provider] : "Electricity";
  const month = l.bill_month ? new Date(l.bill_month + "-01T00:00:00Z").toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }) : null;
  return (
    <Block id="pay">
      <p className="text-[14px] text-ink-2">
        {company} bill{month ? ` for ${month}` : ""}
        {l.issue_date ? `, issued ${formatDate(l.issue_date, { year: false })}` : ""}
        {netMetering(facts) ? ". Solar net-metering connection" : ""}
      </p>
      {p.kind === "pay" && (
        <>
          <h1 className="mt-2 display font-semibold text-[32px] sm:text-[40px] leading-[1.1]" data-source="field:payable_within_due_date">
            Pay <span className="num highlight highlight-draw text-[#14161a]">{rs(p.amount!)}</span>
          </h1>
          <p className={cx("mt-1.5 text-[18px] sm:text-[20px]", p.due ? "font-medium" : "text-ink-3")} data-source="field:due_date">
            {p.due ? `by ${formatDate(p.due, { weekday: true })}` : "Due date: not on this bill"}
          </p>
        </>
      )}
      {p.kind === "nothing" && (
        <>
          <h1 className="mt-2 display font-semibold text-[32px] sm:text-[40px] leading-[1.1]">Nothing to pay</h1>
          {p.credit !== null && <p className="mt-1.5 text-[18px] text-credit font-medium">Your credit of {rs(p.credit)} covers this bill.</p>}
        </>
      )}
      {p.kind === "unknown" && <h1 className="mt-2 display font-semibold text-[26px] leading-tight">The amount to pay isn&apos;t on this bill</h1>}

      {p.kind === "pay" && (
        <div className="mt-5 pt-4 border-t border-dashed border-line flex items-baseline justify-between gap-4" data-source="field:payable_after_due_date">
          <span className="text-[15px] text-ink-2">If you pay after the due date</span>
          {p.late !== null ? (
            <span className="text-right">
              <span className="num text-[17px] font-medium">{rs(p.late)}</span>
              {p.lateExtra !== null && <span className="block text-[14px] text-alert font-medium">{rs(p.lateExtra)} more</span>}
            </span>
          ) : (
            <span className="text-[15px] text-ink-3">{NOT_ON_BILL}</span>
          )}
        </div>
      )}
    </Block>
  );
}

/* ---------- 2. At a glance: six fixed tiles ---------- */
function TileView({ t }: { t: Tile }) {
  return (
    <div className="bg-surface p-4 min-w-0" data-source={t.source}>
      <p className="text-[13px] text-ink-2">{t.label}</p>
      {t.value !== null ? (
        <p
          className={cx(
            "mt-1 font-semibold leading-tight whitespace-nowrap",
            // Numbers in the bill's mono face; words ("Nothing") in the text face.
            /\d/.test(t.value) ? "num" : "font-sans",
            // Long values (meter readings) step down a size so they stay on one line.
            t.value.length > 11 ? "text-[16px] sm:text-[17px]" : "text-[18px] sm:text-[21px]",
            t.tone === "owe" && "text-alert",
            t.tone === "credit" && "text-credit",
          )}
        >
          {t.value}
        </p>
      ) : (
        <p className="mt-1 text-[15px] text-ink-3 leading-tight">{NOT_ON_BILL}</p>
      )}
      {t.value !== null && t.note && <p className="mt-1 text-[13px] text-ink-2 leading-snug">{t.note}</p>}
    </div>
  );
}

/* ---------- Worth knowing: what the numbers above don't say (computed, not AI) ---------- */
function WorthKnowing({ facts }: { facts: BillFacts }) {
  const list = insights(facts);
  if (!list.length) return null;
  return (
    <Block id="notable" title="Worth knowing" note="Things in this bill the numbers above don't say.">
      <ul className="space-y-3">
        {list.map((i) => (
          <li key={i.id} className={cx("border-l-[3px] pl-3 py-0.5", i.tone === "owe" ? "border-alert" : "border-line")}>
            <p className={cx("text-[15px] font-medium", i.tone === "owe" && "text-alert")}>{i.title}</p>
            <p className="text-[15px] text-ink-2">{i.text}</p>
          </li>
        ))}
      </ul>
    </Block>
  );
}

/* ---------- 3. Where the money goes ---------- */
/** Electricity darkest (the main cost), taxes mid grey, extras light grey, unpaid dues alert. */
const SWATCH: Record<Part["tone"], string> = { ink: "bg-ink", grey: "bg-ink-3", light: "bg-[var(--line)] ring-1 ring-inset ring-ink-3/40", owe: "bg-alert" };

function MoneyBlock({ facts, onTap }: { facts: BillFacts; onTap: (l: LineTap) => void }) {
  const split = moneySplit(facts);
  const lines = facts.level1.charges.length + facts.level1.taxes.length;
  const sum = split ? split.parts.reduce((s, p) => s + p.value, 0) : 0;
  return (
    <Block id="money" title="Where the money goes" note={split ? (split.kind === "pay" ? "What makes up the amount to pay." : "What makes up this month's bill.") : "The bill's totals can't be split cleanly, so each line is listed below as printed."}>
      {split && (
        <>
          <div className="flex h-4 w-full gap-[2px] rounded-[4px] overflow-hidden" role="img" aria-label={split.parts.map((p) => `${p.label} ${rs(p.value)}`).join(", ")}>
            {split.parts.map((p) => (
              <div key={p.key} className={SWATCH[p.tone]} style={{ width: `${(p.value / sum) * 100}%` }} />
            ))}
          </div>
          <table className="mt-4 w-full text-[15px]">
            <caption className="sr-only">How the amount to pay is made up</caption>
            <tbody>
              {split.parts.map((p) => (
                <tr key={p.key}>
                  <td className="py-1.5">
                    <span className="inline-flex items-center gap-2.5">
                      <span className={cx("w-2.5 h-2.5 rounded-[3px] shrink-0", SWATCH[p.tone])} aria-hidden />
                      <span className={cx(p.tone === "owe" && "text-alert")}>{p.label}</span>
                    </span>
                  </td>
                  <td className={cx("py-1.5 text-right num", p.tone === "owe" && "text-alert")}>{rs(p.value)}</td>
                </tr>
              ))}
              {split.credit !== null && (
                <tr>
                  <td className="py-1.5 pl-5 text-credit">Credit from earlier bills</td>
                  <td className="py-1.5 text-right num text-credit">− {rs(split.credit)}</td>
                </tr>
              )}
              <tr className="border-t-2 border-ink">
                <td className="pt-2.5 font-semibold">{split.kind === "pay" ? "Amount to pay" : "This month's bill"}</td>
                <td className="pt-2.5 text-right num font-semibold">{rs(split.total)}</td>
              </tr>
            </tbody>
          </table>
          {split.kind === "covered" && <p className="mt-3 text-[15px] text-credit">Your credit from earlier bills covers all of it, so nothing is payable.</p>}
        </>
      )}
      {lines > 0 || facts.level1.total_charges !== null ? (
        split ? (
          <Reveal label={`Show every charge and tax line${lines ? ` (${lines})` : ""}`} openLabel="Hide the lines">
            <MoneyBreakdown facts={facts} onTap={onTap} bare noBar />
          </Reveal>
        ) : (
          <MoneyBreakdown facts={facts} onTap={onTap} bare noBar />
        )
      ) : null}
    </Block>
  );
}

/* ---------- 4. Usage ---------- */
function UsageBlock({ facts }: { facts: BillFacts }) {
  const has = facts.history.some((h) => h.units !== null);
  const sentence = usageSentence(facts);
  return (
    <Block id="usage" title="Your usage over the past months" note={has ? sentence ?? "Units per month, as printed on the bill." : undefined}>
      {has ? <HistoryChart facts={facts} /> : <p className="text-[15px] text-ink-3">This bill doesn&apos;t print past months&apos; usage.</p>}
    </Block>
  );
}

/* ---------- 5. Does it add up ---------- */
function ChecksBlock({ facts }: { facts: BillFacts }) {
  const s = checkSummary(facts.checks);
  const failed = facts.checks.filter((c) => c.status === "fail");
  const skipped = facts.checks.length - s.applicable;
  return (
    <Block id="checks" title="Does the bill add up?" note="We redo the bill's own sums. Values are always shown exactly as printed.">
      {!s.applicable ? (
        <p className="text-[15px] text-ink-3">Not enough numbers are printed to check the sums.</p>
      ) : failed.length === 0 ? (
        <p className="flex items-center gap-2 text-[16px] font-medium text-credit">
          <Check size={20} strokeWidth={2.2} aria-hidden /> Yes. All {s.passed} sums add up.
        </p>
      ) : (
        <div>
          <p className="flex items-center gap-2 text-[16px] font-medium text-alert">
            <CircleAlert size={20} strokeWidth={1.75} aria-hidden /> {failed.length === 1 ? "One sum doesn't" : `${failed.length} sums don't`} add up
          </p>
          <ul className="mt-3 space-y-2">
            {failed.map((c) => (
              <li key={c.id} className="border-l-[3px] border-alert pl-3 py-0.5">
                <p className="text-[15px] font-medium">{c.title}</p>
                <p className="text-[14px] text-ink-2">{c.detail}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[14px] text-ink-2">Check these numbers on the bill image. It may be a misread or a mistake on the bill itself.</p>
        </div>
      )}
      {s.applicable > 0 && (
        <Reveal label={`See each check${skipped ? ` (${skipped} couldn't run: numbers not printed)` : ""}`} openLabel="Hide the checks">
          <CheckList facts={facts} bare />
        </Reveal>
      )}
    </Block>
  );
}

/* ---------- The whole statement ---------- */
export function Statement({ facts: raw, onTap, onAsk, actions }: { facts: BillFacts; onTap: (l: LineTap) => void; onAsk: (q?: string) => void; actions: ReactNode }) {
  const facts = useMemo(() => ({ ...raw, checks: freshChecks(raw) }), [raw]);
  const tiles = glanceTiles(facts);
  const found = tiles.filter((t) => t.value !== null).length;
  const chips = suggestions([facts]).slice(0, 4);
  return (
    <div>
      <article className="rounded-[16px] border border-line bg-surface overflow-hidden" aria-label="Your bill, explained">
        <PayBlock facts={facts} />
        <Block id="glance" title="At a glance" note={found < tiles.length ? `${found} of ${tiles.length} found. The rest isn't printed on this bill.` : "Exactly as printed on the bill."}>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-px bg-line border border-line rounded-[12px] overflow-hidden">
            {tiles.map((t) => (
              <TileView key={t.key} t={t} />
            ))}
          </div>
        </Block>
        <WorthKnowing facts={facts} />
        <MoneyBlock facts={facts} onTap={onTap} />
        <UsageBlock facts={facts} />
        <ChecksBlock facts={facts} />
        <Block id="data" title="All extracted data" note="Every field we read, as JSON you can copy or download.">
          <Reveal label="Show the data" openLabel="Hide the data">
            <AllDetails facts={facts} bare />
          </Reveal>
        </Block>
      </article>

      {/* A different job (asking, not reading), so a different container: tinted, outside the sheet. */}
      <section aria-labelledby="ask-h" className="mt-4 rounded-[16px] bg-surface-2 p-5 sm:p-7">
        <h2 id="ask-h" className="text-[18px] font-semibold">Ask about this bill</h2>
        <p className="mt-1 text-[14px] text-ink-2">Answers use only what&apos;s printed on this bill. A calculator does the maths.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {chips.map((q) => (
            <button key={q} onClick={() => onAsk(q)} className="min-h-10 px-3.5 py-2 rounded-full border border-line bg-surface text-[14px] text-left hover:border-ink-3">
              {q}
            </button>
          ))}
        </div>
        <button onClick={() => onAsk()} className="mt-3 w-full min-h-[52px] rounded-[14px] border border-line bg-surface flex items-center gap-3 px-4 text-left text-ink-3 hover:border-ink-3">
          <MessageCircle size={20} strokeWidth={1.5} className="text-ink-2" aria-hidden />
          <span className="flex-1 text-[15px]">Type your own question…</span>
          <span className="h-9 px-3 rounded-[10px] bg-ink text-bg text-[14px] font-medium grid place-items-center">Ask</span>
        </button>
      </section>

      <div className="mt-4 mb-6 flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}
