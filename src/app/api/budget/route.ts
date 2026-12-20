import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, DAY_RE, str, UUID_RE } from "@/lib/http";
import { localNow } from "@/lib/brief";
import type { Sheet } from "@/lib/plan";
import { findBalances, findLimits, findMonthLimits, findSpending, summarize, type Spend } from "@/lib/budget";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month's budget: plan spending + expenses entered here, against the limit set here or in the plan. */
async function view(userId: string, month?: string) {
  const sql = await db();
  const { day: today } = localNow();
  const m = month && MONTH_RE.test(month) ? month : today.slice(0, 7);
  const [rows, [u], [p]] = await Promise.all([
    sql<{ id: string; day: string; amount: string; category: string; note: string }[]>`
      select id, to_char(day, 'YYYY-MM-DD') as day, amount, category, note from expenses
      where user_id = ${userId} and to_char(day, 'YYYY-MM') = ${m} order by day desc, created_at desc limit 2000`,
    sql<{ budget_limit: string | null; budget_limits: Record<string, number> | null }[]>`
      select budget_limit, budget_limits from users where id = ${userId}`,
    sql<{ sheets: Sheet[] }[]>`select sheets from finance_plans where user_id = ${userId}`,
  ]);
  const manual: Spend[] = rows.map((r) => ({ id: r.id, source: "manual", day: r.day, amount: Number(r.amount), category: r.category, note: r.note }));
  const plan = p ? findSpending(p.sheets) : null;
  // This month's column of a "Ta mesec" table first, else any budget table.
  const planLimits = p ? (findMonthLimits(p.sheets, m) ?? findLimits(p.sheets)) : null;
  const ownLimits = u?.budget_limits && Object.keys(u.budget_limits).length ? u.budget_limits : null;
  const limit = u?.budget_limit != null ? Number(u.budget_limit) : null;
  const v = summarize([...(plan?.items ?? []), ...manual], today, {
    month: m,
    limit,
    limits: ownLimits ?? planLimits?.limits ?? {},
    limitSource: limit != null || ownLimits ? "manual" : planLimits ? "plan" : null,
    planSheet: plan?.sheet ?? null,
  });
  // Start and current balance: as the plan states them, else the current one worked out from the start.
  // Transfers between accounts (to savings) leave the total as it is, so only income and spending count.
  const isNow = m === today.slice(0, 7);
  const b = p ? findBalances(p.sheets, m, isNow) : null;
  const net = Math.round((v.income - v.spent) * 100) / 100;
  const balance = b
    ? {
        sheet: b.sheet,
        start: b.start,
        current: b.current ?? (b.start !== null && isNow ? Math.round((b.start + net) * 100) / 100 : null),
        worked: b.current === null && b.start !== null && isNow,
        forecast: b.forecast ?? null,
        accounts: b.accounts ?? [],
      }
    : null;
  const cats = new Set<string>([...v.categories.map((c) => c.name).filter((n) => n !== "Other"), ...Object.keys(planLimits?.limits ?? {})]);
  return {
    ...v,
    own: { limit, limits: ownLimits },
    limitSheet: planLimits?.sheet ?? null,
    balance,
    planCategories: [...cats].slice(0, 30),
  };
}

export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await view(u.id, new URL(req.url).searchParams.get("month") ?? undefined), {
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
  return Response.json(await view(u.id, day.slice(0, 7)));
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
  return Response.json(await view(u.id));
}

/** Remove an expense entered here: ?id=. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Invalid expense.");
  const sql = await db();
  const [r] = await sql<{ day: string }[]>`delete from expenses where id = ${id} and user_id = ${u.id} returning to_char(day, 'YYYY-MM') as day`;
  return Response.json(await view(u.id, r?.day));
}
