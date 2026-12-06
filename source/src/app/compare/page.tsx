"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Equal, MessageCircle } from "lucide-react";
import { Header } from "@/components/Header";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { PROVIDER_NAME } from "@/components/bill/Sections";
import { Button, Card, cx, EmptyState, ICON, Skeleton } from "@/components/ui";
import { CHARGE_TYPE_LABEL, TAX_TYPE_LABEL } from "@/core/metrics";
import { CHARGE_TYPES, TAX_TYPES, type BillFacts } from "@/core/schema";
import { loadSampleManifest, precomputedSamples } from "@/lib/bills";
import { formatAmount, formatMonth } from "@/lib/format";
import { billStore, imageSrc, type BillRecord } from "@/lib/store";

interface Row {
  label: string;
  a: number | null;
  b: number | null;
  unit: "pkr" | "units";
  estimate?: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const sumType = <T extends string>(xs: { type: T; amount: number }[], t: T) => {
  const m = xs.filter((x) => x.type === t);
  return m.length ? r2(m.reduce((s, x) => s + x.amount, 0)) : null;
};

function compareRows(a: BillFacts, b: BillFacts): Row[] {
  const A = a.level1;
  const B = b.level1;
  const cpu = (f: BillFacts) => (f.level1.current_bill !== null && f.level1.units_consumed ? r2(f.level1.current_bill / f.level1.units_consumed) : null);
  const rows: Row[] = [
    { label: "Payable by due date", a: A.payable_within_due_date, b: B.payable_within_due_date, unit: "pkr" },
    { label: "This month's bill", a: A.current_bill, b: B.current_bill, unit: "pkr" },
    { label: "Units used", a: A.units_consumed, b: B.units_consumed, unit: "units" },
    { label: "Cost per unit", a: cpu(a), b: cpu(b), unit: "pkr", estimate: true },
  ];
  for (const t of CHARGE_TYPES) {
    const x = sumType(A.charges, t);
    const y = sumType(B.charges, t);
    if (x !== null || y !== null) rows.push({ label: CHARGE_TYPE_LABEL[t], a: x, b: y, unit: "pkr" });
  }
  for (const t of TAX_TYPES) {
    const x = sumType(A.taxes, t);
    const y = sumType(B.taxes, t);
    if (x !== null || y !== null) rows.push({ label: TAX_TYPE_LABEL[t], a: x, b: y, unit: "pkr" });
  }
  if (A.taxes.length === 0 || B.taxes.length === 0) rows.push({ label: "Total taxes", a: A.total_taxes, b: B.total_taxes, unit: "pkr" });
  rows.push({ label: "Arrears", a: A.arrears, b: B.arrears, unit: "pkr" });
  return rows;
}

const name = (f: BillFacts) => `${f.level1.provider ? PROVIDER_NAME[f.level1.provider] : "Bill"} ${f.level1.bill_month ? formatMonth(f.level1.bill_month, "short") : ""}`.trim();

function compareSentence(a: BillFacts, b: BillFacts): string {
  const x = a.level1.payable_within_due_date ?? a.level1.current_bill;
  const y = b.level1.payable_within_due_date ?? b.level1.current_bill;
  if (x === null || y === null) return "One of these bills doesn't show the amount payable, so only the printed lines are compared.";
  const d = r2(y - x);
  const ua = a.level1.units_consumed;
  const ub = b.level1.units_consumed;
  const units = ua !== null && ub !== null ? ` on ${ub.toLocaleString("en-US")} units vs ${ua.toLocaleString("en-US")}` : "";
  if (d === 0) return `Both bills ask for PKR ${formatAmount(x)}${units}.`;
  return `${name(b)} asks for PKR ${formatAmount(Math.abs(d))} ${d > 0 ? "more" : "less"} than ${name(a)}${units}.`;
}

function fmt(v: number | null, unit: Row["unit"]) {
  if (v === null) return <span className="text-ink-3 font-sans text-[13px]">Not on bill</span>;
  return unit === "pkr" ? `${v < 0 ? "-" : ""}${formatAmount(v)}` : v.toLocaleString("en-US");
}

function Delta({ a, b, unit }: { a: number | null; b: number | null; unit: Row["unit"] }) {
  if (a === null || b === null) return <span className="text-ink-3">—</span>;
  const d = r2(b - a);
  if (d === 0)
    return (
      <span className="inline-flex items-center gap-1 text-ink-2">
        <Equal size={14} strokeWidth={1.5} aria-hidden /> same
      </span>
    );
  // For costs: higher in --alert, lower in --credit. Units follow the same rule (more units, more cost).
  return (
    <span className={cx("inline-flex items-center gap-0.5", d > 0 ? "text-alert" : "text-credit")}>
      {d > 0 ? <ArrowUp size={14} strokeWidth={2} aria-label="higher" /> : <ArrowDown size={14} strokeWidth={2} aria-label="lower" />}
      {unit === "pkr" ? formatAmount(Math.abs(d)) : Math.abs(d).toLocaleString("en-US")}
    </span>
  );
}

function Picker({ bills, value, onPick, label, exclude }: { bills: BillRecord[]; value: string | null; onPick: (id: string) => void; label: string; exclude?: string | null }) {
  return (
    <div>
      <p className="text-[14px] font-medium mb-2">{label}</p>
      <ul className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {bills
          .filter((b) => b.id !== exclude)
          .map((b) => (
            <li key={b.id} className="shrink-0">
              <button onClick={() => onPick(b.id)} aria-pressed={value === b.id} className={cx("w-[132px] text-left rounded-[12px] border p-2 transition-colors", value === b.id ? "border-volt bg-[var(--volt-wash)]" : "border-line bg-surface hover:bg-surface-2")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageSrc(b)} alt="" className="w-full h-16 object-cover object-top rounded-[8px] border border-line" />
                <span className="block text-[13px] font-medium mt-1.5 truncate">{b.facts ? name(b.facts) : b.fileName}</span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

function ComparePage() {
  const params = useSearchParams();
  const router = useRouter();
  const [bills, setBills] = useState<BillRecord[] | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const a = params.get("a");
  const b = params.get("b");

  useEffect(() => {
    (async () => {
      const own = (await billStore.list()).filter((x) => x.facts);
      const manifest = await loadSampleManifest();
      const pre = await precomputedSamples();
      const samples: BillRecord[] = pre
        .filter((f) => !own.some((o) => o.id === f.id))
        .map((f) => {
          const m = manifest.find((s) => s.file === f.fileName || s.id === f.fileName.replace(/\.[^.]+$/, ""));
          return { id: f.id, fileName: f.fileName, imageUrl: m?.image, facts: f, sample: true, createdAt: "" };
        });
      setBills([...own, ...samples]);
    })();
  }, []);

  const set = (k: "a" | "b", id: string) => {
    const q = new URLSearchParams(params.toString());
    q.set(k, id);
    router.replace(`/compare?${q.toString()}`);
  };

  const A = bills?.find((x) => x.id === a)?.facts ?? null;
  const B = bills?.find((x) => x.id === b)?.facts ?? null;
  const rows = useMemo(() => (A && B ? compareRows(A, B) : []), [A, B]);

  return (
    <>
      <Header back />
      <main id="main" className="mx-auto max-w-[960px] px-4 sm:px-6 py-6 sm:py-10">
        <h1 className="display text-[28px] font-semibold">Compare two bills</h1>
        {bills === null ? (
          <Skeleton className="mt-6 h-40 w-full" />
        ) : bills.length < 2 ? (
          <div className="mt-6">
            <EmptyState title="You need two read bills to compare">Open two bills (or samples) first; they&apos;ll appear here.</EmptyState>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            <Picker bills={bills} value={a} onPick={(id) => set("a", id)} label="First bill" exclude={b} />
            <Picker bills={bills} value={b} onPick={(id) => set("b", id)} label="Second bill" exclude={a} />
          </div>
        )}

        {A && B && (
          <>
            <Card className="mt-8 p-5 sm:p-6">
              <p className="text-[20px] sm:text-[22px] font-semibold display">{compareSentence(A, B)}</p>
              <div className="mt-5 overflow-x-auto">
                <table className="w-full text-[14px] sm:text-[15px] min-w-[420px]">
                  <caption className="sr-only">Line by line comparison</caption>
                  <thead>
                    <tr className="text-left text-ink-2 border-b border-line">
                      <th scope="col" className="py-2 font-medium w-[34%]"></th>
                      <th scope="col" className="py-2 font-medium text-right">{name(A)}</th>
                      <th scope="col" className="py-2 font-medium text-right">{name(B)}</th>
                      <th scope="col" className="py-2 font-medium text-right">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label} className="border-b border-line last:border-0">
                        <th scope="row" className="py-2.5 text-left font-normal">
                          {r.label}
                          {r.estimate && <span className="block text-[12px] text-ink-3">Estimate: bill ÷ units</span>}
                        </th>
                        <td className="py-2.5 text-right num">{fmt(r.a, r.unit)}</td>
                        <td className="py-2.5 text-right num">{fmt(r.b, r.unit)}</td>
                        <td className="py-2.5 text-right num whitespace-nowrap">
                          <Delta a={r.a} b={r.b} unit={r.unit} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-[12px] text-ink-3">Amounts in PKR as printed. Change = second bill minus first.</p>
              <Button className="mt-4" icon={<MessageCircle {...ICON} aria-hidden />} onClick={() => setAskOpen(true)}>
                Ask about both
              </Button>
            </Card>
            {askOpen && (
              <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
                <div className="absolute inset-0 bg-[rgba(14,15,18,0.45)]" onClick={() => setAskOpen(false)} aria-hidden />
                <div role="dialog" aria-label="Ask about both bills" className="relative w-full sm:max-w-[560px] h-[88dvh] sm:h-[80dvh] rounded-t-[20px] sm:rounded-[16px] border border-line overflow-hidden shadow-[var(--shadow-float)] flex flex-col bg-bg">
                  <ChatPanel facts={[A, B]} threadId={`compare:${A.id}:${B.id}`} className="flex-1" title="Ask about both bills" autoFocus onClose={() => setAskOpen(false)} />
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ComparePage />
    </Suspense>
  );
}
