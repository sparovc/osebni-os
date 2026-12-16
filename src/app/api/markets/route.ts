import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { DEFAULT_WATCHLIST, getQuote, RANGES, SYMBOL_RE, type Range } from "@/lib/markets";

export const dynamic = "force-dynamic";

type Row = { symbol: string; name: string };

async function watchlist(userId: string): Promise<Row[]> {
  const sql = await db();
  const [u] = await sql<{ watchlist_init: boolean }[]>`select watchlist_init from users where id = ${userId}`;
  if (u && !u.watchlist_init) {
    // First visit: start with a default list the user can change.
    await sql.begin(async (tx) => {
      await tx`update users set watchlist_init = true where id = ${userId}`;
      await tx`insert into watchlist ${tx(DEFAULT_WATCHLIST.map(([symbol, name], i) => ({ user_id: userId, symbol, name, position: i })))} on conflict do nothing`;
    });
  }
  return sql<Row[]>`select symbol, name from watchlist where user_id = ${userId} order by position, created_at`;
}

/** The user's watchlist with prices and a chart for ?range=1d|5d|1mo|1y. Symbols that fail come back with quote: null. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const r = new URL(req.url).searchParams.get("range") ?? "1d";
  const range: Range = r in RANGES ? (r as Range) : "1d";
  const list = await watchlist(u.id);
  const items = await Promise.all(
    list.map(async (w) => {
      try {
        const q = await getQuote(w.symbol, range, w.name);
        return { symbol: w.symbol, name: w.name || q?.name || w.symbol, quote: q };
      } catch {
        return { symbol: w.symbol, name: w.name || w.symbol, quote: null };
      }
    }),
  );
  return Response.json({ range, items }, { headers: { "Cache-Control": "private, no-store" } });
}

/** Add a symbol: { symbol, name? }. It is checked against the data source first. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const symbol = str(b.symbol, 20).toUpperCase();
  if (!SYMBOL_RE.test(symbol)) return bad("Enter a symbol like AAPL, BMW.DE or BTC-EUR.");
  const sql = await db();
  await watchlist(u.id);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from watchlist where user_id = ${u.id}`;
  if (n >= 30) return bad("At most 30 symbols.");
  let q;
  try {
    q = await getQuote(symbol, "1d");
  } catch {
    return bad("Market data isn't reachable right now. Try again later.", 502);
  }
  if (!q) return bad(`No prices found for ${symbol}.`);
  const name = str(b.name, 80) || q.name || symbol;
  await sql`
    insert into watchlist (user_id, symbol, name, position)
    values (${u.id}, ${symbol}, ${name}, ${n})
    on conflict (user_id, symbol) do nothing`;
  return Response.json({ symbol, name, quote: q });
}

/** Remove ?symbol=. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const symbol = new URL(req.url).searchParams.get("symbol") ?? "";
  if (!SYMBOL_RE.test(symbol)) return bad("Invalid symbol.");
  const sql = await db();
  await sql`delete from watchlist where user_id = ${u.id} and symbol = ${symbol}`;
  return Response.json({ ok: true });
}
