import { db } from "./db";
import { getQuote } from "./markets";
import type { Sheet } from "./plan";
import {
  findHoldings,
  normalizeCurrency,
  valuate,
  type Holding,
  type PricedQuote,
} from "./portfolio";

type Row = {
  id: string;
  symbol: string | null;
  name: string;
  quantity: string | null;
  cost: string | null;
  invested: string | null;
  value: string | null;
};
const n = (v: string | null) => (v == null ? null : Number(v));

/** The user's holdings (plan + entered by hand) valued in EUR with Yahoo prices. */
export async function loadPortfolio(userId: string) {
  const sql = await db();
  const rows = await sql<Row[]>`
    select id, symbol, name, quantity, cost, invested, value from holdings where user_id = ${userId} order by created_at`;
  const manual: Holding[] = rows.map((r) => ({
    id: r.id,
    source: "manual",
    symbol: r.symbol,
    name: r.name,
    quantity: n(r.quantity),
    cost: n(r.cost),
    invested: n(r.invested),
    value: n(r.value),
  }));
  const [p] = await sql<
    { sheets: Sheet[] }[]
  >`select sheets from finance_plans where user_id = ${userId}`;
  const fromPlan = p ? findHoldings(p.sheets) : [];
  const all = [...fromPlan, ...manual];

  const symbols = [
    ...new Set(all.map((h) => h.symbol).filter((s): s is string => !!s)),
  ];
  const quotes: Record<string, PricedQuote> = {};
  await Promise.all(
    symbols.map(async (s) => {
      const q = await getQuote(s, "1d").catch(() => null);
      quotes[s] = q
        ? {
            price: q.price,
            currency: q.currency,
            change: q.change,
            name: q.name,
          }
        : null;
    }),
  );
  const currencies = [
    ...new Set(
      Object.values(quotes).map((q) =>
        q ? normalizeCurrency(q.price, q.currency).currency : "EUR",
      ),
    ),
  ].filter((c) => c !== "EUR");
  const fx: Record<string, number> = {};
  await Promise.all(
    currencies.map(async (c) => {
      const q = await getQuote(`EUR${c}=X`, "1d").catch(() => null);
      if (q?.price) fx[c] = q.price;
    }),
  );
  return {
    ...valuate(all, quotes, fx),
    planSheet: fromPlan[0]?.sheet ?? null,
    missing: symbols.filter((s) => !quotes[s]),
  };
}
