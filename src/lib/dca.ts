import { SYMBOL_RE } from "./markets";

/** A monthly investing plan: buy `amount` € of `symbol` on `day` (1–28) of every month. */
export type DcaPlan = {
  id: string;
  symbol: string;
  name: string;
  amount: number;
  day: number;
  active: boolean;
};

/** One month done: what was put in, at what price (EUR) and how many units that bought. */
export type DcaEntry = { month: string; amount: number; price: number | null; shares: number | null };

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH_RE.test(v);

/** Validates a plan from a request body; `partial` checks only the fields that are there. Error text when wrong. */
export function cleanDca(b: Record<string, unknown>, partial = false): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial || "symbol" in b) {
    const s = typeof b.symbol === "string" ? b.symbol.trim().toUpperCase() : "";
    if (!SYMBOL_RE.test(s)) return "Pick the ETF or fund (its symbol, e.g. VWCE.DE).";
    out.symbol = s;
  }
  if (!partial || "name" in b) out.name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  if (!partial || "amount" in b) {
    const a = typeof b.amount === "string" ? Number(b.amount.replace(",", ".")) : Number(b.amount);
    if (!Number.isFinite(a) || a < 1 || a > 100000) return "The amount must be between 1 and 100,000 €.";
    out.amount = Math.round(a * 100) / 100;
  }
  if (!partial || "day" in b) {
    const d = Number(b.day);
    if (!Number.isInteger(d) || d < 1 || d > 28) return "Pick a day from 1 to 28 (every month has those).";
    out.day = d;
  }
  if ("active" in b) out.active = b.active !== false;
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
export const monthOf = (day: string) => day.slice(0, 7);
export const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${pad(mo + 1)}`;
};

/**
 * Where a plan stands today: the date of this month's buy (or next month's once this one is done),
 * whether it is due now and how many days late.
 */
export function dcaStatus(plan: Pick<DcaPlan, "day" | "active">, today: string, done: Set<string>) {
  const m = monthOf(today);
  const thisDate = `${m}-${pad(plan.day)}`;
  const doneNow = done.has(m);
  const next = doneNow || !plan.active ? `${nextMonth(m)}-${pad(plan.day)}` : thisDate;
  const late = plan.active && !doneNow && today >= thisDate ? Number(today.slice(8)) - plan.day : null;
  return { next, due: late != null, late: late ?? 0, doneNow };
}

/**
 * Which phone reminder belongs today: 1 on the day (or the two days after, if the pinger missed it),
 * 2 a nudge three to five days late, 0 none. Each is sent once a month.
 */
export function reminderStage(plan: Pick<DcaPlan, "day" | "active">, today: string, done: Set<string>): 0 | 1 | 2 {
  const s = dcaStatus(plan, today, done);
  if (!s.due) return 0;
  if (s.late <= 2) return 1;
  if (s.late <= 5) return 2;
  return 0;
}

/** Units a sum buys at a price, to 4 decimals (most brokers allow fractions). */
export const sharesFor = (amount: number, price: number | null) =>
  price && price > 0 ? Math.floor((amount / price) * 10000) / 10000 : null;

/** Totals over the months done: put in, units, and the average price paid (cost averaging). */
export function dcaSummary(log: DcaEntry[]) {
  const invested = Math.round(log.reduce((s, e) => s + e.amount, 0) * 100) / 100;
  const priced = log.filter((e) => e.shares != null && e.shares > 0);
  const shares = Math.round(priced.reduce((s, e) => s + (e.shares ?? 0), 0) * 10000) / 10000;
  const paid = priced.reduce((s, e) => s + e.amount, 0);
  return {
    months: log.length,
    invested,
    shares,
    avgPrice: shares > 0 ? Math.round((paid / shares) * 100) / 100 : null,
  };
}
