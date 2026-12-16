import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { getQuote, SYMBOL_RE } from "@/lib/markets";
import type { Sheet } from "@/lib/plan";
import {
  findHoldings,
  normalizeCurrency,
  valuate,
  type Holding,
  type PricedQuote,
} from "@/lib/portfolio";

export const dynamic = "force-dynamic";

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

async function load(userId: string) {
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

/** Holdings from the financial plan (if it has a holdings table) and entered by hand, valued in EUR. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await load(u.id));
}

const pos = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** { symbol, quantity, cost?, invested?, name? } for a priced holding, or { name, value, invested? } for one without a symbol. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const symbol =
    typeof b.symbol === "string" && b.symbol.trim()
      ? b.symbol.trim().toUpperCase()
      : null;
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 80) : "";
  const quantity = pos(b.quantity);
  const value = pos(b.value);
  if (symbol && !SYMBOL_RE.test(symbol)) return bad("Unknown symbol.");
  if (symbol ? !quantity : !name || value === null)
    return bad(
      symbol
        ? "Enter how many units you hold."
        : "Enter a name and its value in EUR.",
    );
  const sql = await db();
  const [{ c }] = await sql<
    { c: number }[]
  >`select count(*)::int as c from holdings where user_id = ${u.id}`;
  if (c >= 60) return bad("Up to 60 holdings.");
  await sql`
    insert into holdings (user_id, symbol, name, quantity, cost, invested, value)
    values (${u.id}, ${symbol}, ${name || symbol}, ${symbol ? quantity : null}, ${symbol ? pos(b.cost) : null}, ${pos(b.invested)}, ${symbol ? null : value})`;
  return Response.json(await load(u.id));
}

/** ?id=<holding> */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id))
    return bad(
      "Only holdings entered here can be removed; edit the plan for the others.",
    );
  const sql = await db();
  await sql`delete from holdings where id = ${id} and user_id = ${u.id}`;
  return Response.json(await load(u.id));
}
