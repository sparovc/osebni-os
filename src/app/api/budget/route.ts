import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, DAY_RE, str, UUID_RE } from "@/lib/http";
import { localNow } from "@/lib/brief";
import { budgetView } from "@/lib/budgetView";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await budgetView(u.id, new URL(req.url).searchParams.get("month") ?? undefined), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

const money = (v: unknown) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n < 1e7 ? Math.round(n * 100) / 100 : null;
};

/** Add an expense: { amount, category?, note?, day? }. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const amount = money(b.amount);
  if (!amount) return bad("Enter the amount in EUR, e.g. 14.50.");
  const { day: today } = localNow();
  const day = typeof b.day === "string" && DAY_RE.test(b.day) ? b.day : today;
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from expenses where user_id = ${u.id}`;
  if (n >= 20000) return bad("Too many expenses stored.");
  await sql`insert into expenses (user_id, day, amount, category, note) values (${u.id}, ${day}::date, ${amount}, ${str(b.category, 40)}, ${str(b.note, 80)})`;
  return Response.json(await budgetView(u.id, day.slice(0, 7)));
}

/** Set the monthly budget: { limit: number | null, limits?: { category: amount } | null }. null clears it. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const limit = b.limit === null || b.limit === "" ? null : money(b.limit);
  if (b.limit != null && b.limit !== "" && limit === null) return bad("Enter the monthly budget in EUR, e.g. 420.");
  let limits: Record<string, number> | null = null;
  if (b.limits && typeof b.limits === "object") {
    limits = {};
    for (const [k, v] of Object.entries(b.limits as Record<string, unknown>).slice(0, 30)) {
      const name = k.trim().slice(0, 40);
      const a = money(v);
      if (name && a) limits[name] = a;
    }
    if (!Object.keys(limits).length) limits = null;
  }
  const sql = await db();
  await sql`update users set budget_limit = ${limit}, budget_limits = ${limits ? sql.json(limits) : null} where id = ${u.id}`;
  return Response.json(await budgetView(u.id));
}

/** Remove an expense entered here: ?id=. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Invalid expense.");
  const sql = await db();
  const [r] = await sql<{ day: string }[]>`delete from expenses where id = ${id} and user_id = ${u.id} returning to_char(day, 'YYYY-MM') as day`;
  return Response.json(await budgetView(u.id, r?.day));
}
