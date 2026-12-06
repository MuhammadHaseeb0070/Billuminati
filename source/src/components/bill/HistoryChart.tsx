"use client";
/** Usage history (stretch S2): units per month, current month in volt, average as a labelled line. Lazy-loaded. */
import { useState } from "react";
import { Bar, BarChart, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { BillFacts } from "@/core/schema";
import { formatAmount, formatMonth } from "@/lib/format";

interface Row {
  key: string;
  label: string;
  long: string;
  units: number;
  amount: number | null;
  current: boolean;
}

export function historyRows(f: BillFacts): Row[] {
  const rows: Row[] = f.history
    .filter((h) => h.units !== null)
    .map((h, i) => ({
      key: h.month ?? `${i}`,
      label: h.month ? formatMonth(h.month, "tiny") : h.monthLabel,
      long: h.month ? formatMonth(h.month, "short") : h.monthLabel,
      units: h.units!,
      amount: h.amount,
      current: Boolean(h.month && h.month === f.level1.bill_month),
    }));
  // If the printed history doesn't include this month, append it from the bill (marked as this month).
  if (f.level1.units_consumed !== null && f.level1.bill_month && !rows.some((r) => r.current) && rows.length) {
    rows.push({ key: f.level1.bill_month, label: formatMonth(f.level1.bill_month, "tiny"), long: `${formatMonth(f.level1.bill_month, "short")} (this bill)`, units: f.level1.units_consumed, amount: f.level1.current_bill, current: true });
  }
  return rows;
}

function TooltipBox({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px] shadow-[var(--shadow-float)]">
      <p className="font-semibold">{r.long}</p>
      <p className="num">{r.units.toLocaleString("en-US")} units</p>
      {r.amount !== null && <p className="num text-ink-2">PKR {formatAmount(r.amount)}</p>}
    </div>
  );
}

export default function HistoryChart({ facts }: { facts: BillFacts }) {
  const rows = historyRows(facts);
  const [table, setTable] = useState(false);
  const hist = facts.history.filter((h) => h.units !== null).map((h) => h.units!);
  const avg = hist.length ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
  if (!rows.length) return null;
  return (
    <div>
      {table ? (
        <table className="w-full text-[14px]">
          <caption className="sr-only">Units per month from the bill&apos;s history table</caption>
          <thead>
            <tr className="text-left text-ink-2 border-b border-line">
              <th className="py-2 font-medium">Month</th>
              <th className="py-2 font-medium text-right">Units</th>
              <th className="py-2 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line" data-source={`history:${r.key}`}>
                <td className="py-2">{r.long}{r.current ? " (this month)" : ""}</td>
                <td className="py-2 text-right num">{r.units.toLocaleString("en-US")}</td>
                <td className="py-2 text-right num">{r.amount !== null ? `PKR ${formatAmount(r.amount)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="h-[220px] -ml-2" aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 22, right: 56, bottom: 0, left: 0 }} barCategoryGap="22%">
              <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line)" }} tick={{ fill: "var(--ink-2)", fontSize: 12 }} interval="preserveStartEnd" minTickGap={4} />
              <YAxis width={38} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 12, fontFamily: "var(--font-mono)" }} allowDecimals={false} />
              <Tooltip content={<TooltipBox />} cursor={{ fill: "var(--surface-2)" }} isAnimationActive={false} />
              {avg !== null && (
                <ReferenceLine
                  y={avg}
                  stroke="var(--ink-2)"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{ value: `avg ${Math.round(avg)}`, position: "right", fill: "var(--ink-2)", fontSize: 12 }}
                />
              )}
              <Bar dataKey="units" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                {rows.map((r) => (
                  <Cell key={r.key} fill={r.current ? "var(--volt)" : "var(--ink-3)"} fillOpacity={r.current ? 1 : 0.55} />
                ))}
                <LabelList dataKey="units" content={(p) => {
                  const { x, y, width, index } = p as { x: number; y: number; width: number; index: number };
                  if (!rows[index]?.current) return null;
                  return (
                    <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--ink)" fontFamily="var(--font-mono)">
                      {rows[index].units}
                    </text>
                  );
                }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-3 text-[13px] text-ink-2">
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px] bg-volt" aria-hidden />This month</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px] bg-ink-3 opacity-60" aria-hidden />Earlier months</span>
        </span>
        <button onClick={() => setTable((t) => !t)} className="underline underline-offset-2 hover:text-ink min-h-11 px-1">
          {table ? "Show chart" : "Show as table"}
        </button>
      </div>
    </div>
  );
}
