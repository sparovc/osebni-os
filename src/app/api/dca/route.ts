import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, UUID_RE } from "@/lib/http";
import { localNow } from "@/lib/brief";
import { cleanDca, isMonth, monthOf, sharesFor } from "@/lib/dca";
import { eurQuote, loadDca } from "@/lib/dcaDb";

export const dynamic = "force-dynamic";

const reply = async (userId: string) =>
  Response.json({ plans: await loadDca(userId) }, { headers: { "Cache-Control": "private, no-store" } });

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return reply(u.id);
}

/** A new plan: { symbol, name?, amount, day }. Up to 10. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const p = cleanDca(await body(req));
  if (typeof p === "string") return bad(p);
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from dca_plans where user_id = ${u.id}`;
  if (n >= 10) return bad("Up to 10 plans.");
  if (!(await eurQuote(p.symbol as string))) return bad("No price found for that symbol. Pick it from the list.");
  await sql`insert into dca_plans ${sql({ user_id: u.id, ...p })}`;
  return reply(u.id);
}

/**
 * { id, ...fields } edits a plan (amount, day, active). { id, done: true, month?, amount?, price? } marks a
 * month as bought (price in EUR; today's price when left out); { id, done: false, month? } takes it back.
 */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown plan.");
  const sql = await db();
  const [plan] = await sql<{ symbol: string; amount: string }[]>`
    select symbol, amount from dca_plans where id = ${b.id} and user_id = ${u.id}`;
  if (!plan) return bad("Unknown plan.", 404);
  const month = b.month === undefined ? monthOf(localNow().day) : b.month;
  if ("done" in b && (!isMonth(month) || month > monthOf(localNow().day))) return bad("Which month?");
  if (b.done === false) {
    await sql`delete from dca_log where plan_id = ${b.id} and user_id = ${u.id} and month = ${month as string}`;
    return reply(u.id);
  }
  if (b.done === true) {
    const amount = b.amount == null || b.amount === "" ? Number(plan.amount) : Number(String(b.amount).replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return bad("The amount must be a number of euros.");
    let price = b.price == null || b.price === "" ? null : Number(String(b.price).replace(",", "."));
    if (price != null && (!Number.isFinite(price) || price <= 0 || price > 1e6)) return bad("The price must be a number of euros.");
    price ??= (await eurQuote(plan.symbol))?.price ?? null;
    const row = {
      plan_id: b.id,
      user_id: u.id,
      month: month as string,
      amount: Math.round(amount * 100) / 100,
      price,
      shares: sharesFor(amount, price),
    };
    await sql`insert into dca_log ${sql(row)} on conflict (plan_id, month) do update
      set amount = excluded.amount, price = excluded.price, shares = excluded.shares, created_at = now()`;
    return reply(u.id);
  }
  const f = cleanDca(b, true);
  if (typeof f === "string") return bad(f);
  delete f.symbol; // a plan keeps its fund; make a new plan for another one
  if (!Object.keys(f).length) return bad("Nothing to change.");
  await sql`update dca_plans set ${sql(f)} where id = ${b.id} and user_id = ${u.id}`;
  return reply(u.id);
}

/** ?id=<plan> */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Unknown plan.");
  const sql = await db();
  await sql`delete from dca_plans where id = ${id} and user_id = ${u.id}`;
  return reply(u.id);
}
