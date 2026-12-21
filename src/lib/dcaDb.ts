import { db } from "./db";
import { getQuote } from "./markets";
import { normalizeCurrency } from "./portfolio";
import { localNow } from "./brief";
import { dcaStatus, dcaSummary, sharesFor, type DcaEntry, type DcaPlan } from "./dca";

/** Today's price in EUR (Yahoo; other currencies converted), its move today, and the fund's name. */
export async function eurQuote(symbol: string) {
  const q = await getQuote(symbol, "1d").catch(() => null);
  if (!q?.price) return null;
  const { price, currency } = normalizeCurrency(q.price, q.currency);
  let eur = price;
  if (currency !== "EUR") {
    const fx = await getQuote(`EUR${currency}=X`, "1d").catch(() => null);
    if (!fx?.price) return null;
    eur = price / fx.price;
  }
  return { price: Math.round(eur * 10000) / 10000, change: q.change, name: q.name };
}

export type DcaView = DcaPlan & {
  price: number | null;
  change: number | null;
  /** Units this month's amount buys at today's price. */
  estShares: number | null;
  next: string;
  due: boolean;
  late: number;
  doneNow: boolean;
  log: DcaEntry[];
  summary: ReturnType<typeof dcaSummary>;
  /** Value of the units bought through the plan, at today's price. */
  value: number | null;
};

type PlanRow = { id: string; symbol: string; name: string; amount: string; day: number; active: boolean };
type LogRow = { plan_id: string; month: string; amount: string; price: string | null; shares: string | null };

export async function loadDca(userId: string, withPrices = true): Promise<DcaView[]> {
  const sql = await db();
  const plans = await sql<PlanRow[]>`select id, symbol, name, amount, day, active from dca_plans where user_id = ${userId} order by created_at`;
  if (!plans.length) return [];
  const logs = await sql<LogRow[]>`
    select plan_id, month, amount, price, shares from dca_log where user_id = ${userId} order by month desc`;
  const today = localNow().day;
  const quotes = new Map<string, Awaited<ReturnType<typeof eurQuote>>>();
  if (withPrices)
    await Promise.all([...new Set(plans.map((p) => p.symbol))].map(async (s) => quotes.set(s, await eurQuote(s))));
  const num = (v: string | null) => (v == null ? null : Number(v));
  return plans.map((p) => {
    const log: DcaEntry[] = logs
      .filter((l) => l.plan_id === p.id)
      .map((l) => ({ month: l.month, amount: Number(l.amount), price: num(l.price), shares: num(l.shares) }));
    const plan: DcaPlan = { id: p.id, symbol: p.symbol, name: p.name || p.symbol, amount: Number(p.amount), day: p.day, active: p.active };
    const q = quotes.get(p.symbol) ?? null;
    const summary = dcaSummary(log);
    return {
      ...plan,
      ...dcaStatus(plan, today, new Set(log.map((l) => l.month))),
      price: q?.price ?? null,
      change: q?.change ?? null,
      estShares: sharesFor(plan.amount, q?.price ?? null),
      log: log.slice(0, 24),
      summary,
      value: q?.price && summary.shares ? Math.round(summary.shares * q.price * 100) / 100 : null,
    };
  });
}
