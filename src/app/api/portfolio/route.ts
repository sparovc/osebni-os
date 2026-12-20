import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { SYMBOL_RE } from "@/lib/markets";
import { loadPortfolio as load } from "@/lib/portfolioLoad";

export const dynamic = "force-dynamic";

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
