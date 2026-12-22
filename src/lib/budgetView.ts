import { db } from "./db";
import { localNow } from "./brief";
import type { Sheet } from "./plan";
import { findBalances, findLimits, findMonthLimits, findSpending, summarize, type Spend } from "./budget";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month's budget: plan spending + expenses entered here, against the limit set here or in the plan. */
export async function budgetView(userId: string, month?: string) {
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
