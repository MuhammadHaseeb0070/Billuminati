/** Display formatting. Amounts keep printed precision; negatives read as credit. */

export function formatAmount(n: number): string {
  const abs = Math.abs(n);
  const hasDecimals = Math.round(abs * 100) % 100 !== 0;
  return abs.toLocaleString("en-US", { minimumFractionDigits: hasDecimals ? 2 : 0, maximumFractionDigits: 2 });
}

export function pkr(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return `${n < 0 ? "-" : ""}PKR ${formatAmount(n)}`;
}

export function formatNumber(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d ?? 1));
}

/** "Mon 22 Sep 2026" */
export function formatDate(iso: string | null, opts: { weekday?: boolean; year?: boolean } = {}): string {
  if (!iso) return "—";
  const d = parseIso(iso);
  const parts = [opts.weekday ? DAYS[d.getUTCDay()] : null, String(d.getUTCDate()), MONTHS[d.getUTCMonth()], opts.year === false ? null : String(d.getUTCFullYear())];
  return parts.filter(Boolean).join(" ");
}

/** "March 2026" / "Mar 26" */
export function formatMonth(ym: string | null, style: "long" | "short" | "tiny" = "long"): string {
  if (!ym) return "—";
  const [y, m] = ym.split("-").map(Number);
  if (style === "long") return `${MONTHS_LONG[m - 1]} ${y}`;
  if (style === "short") return `${MONTHS[m - 1]} ${y}`;
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
}

export function pct(n: number, digits = 1): string {
  return `${n.toFixed(digits)}%`;
}

export function plural(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}
