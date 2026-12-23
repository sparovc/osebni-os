import { db } from "./db";
import { addItems } from "./kitchenDb";
import { widgetKeyHash } from "./widget";
import { QUICK_PER_HOUR, type QuickItem, type SavedItem } from "./quick";

/** The user an add key belongs to, or null. */
export async function userForQuickKey(key: string) {
  const sql = await db();
  const [u] = await sql<{ id: string }[]>`select id from users where quick_key = ${widgetKeyHash(key)}`;
  return u ?? null;
}

/**
 * Counts one add against the hour's allowance and notes when the key was used. False when the hour's adds are
 * used up. The window starts with the first add after an hour without one.
 */
export async function takeQuickTurn(userId: string) {
  const sql = await db();
  const [r] = await sql<{ quick_n: number }[]>`
    update users set
      quick_n = case when quick_since is null or quick_since < now() - interval '1 hour' then 1 else quick_n + 1 end,
      quick_since = case when quick_since is null or quick_since < now() - interval '1 hour' then now() else quick_since end,
      quick_used_at = now()
    where id = ${userId}
    returning quick_n`;
  return Boolean(r) && r.quick_n <= QUICK_PER_HOUR;
}

/** Saves what was read from the text, in order. Every insert names the user, so nothing else can change. */
export async function saveQuick(userId: string, items: QuickItem[]): Promise<SavedItem[]> {
  const sql = await db();
  const out: SavedItem[] = [];
  for (const it of items) {
    if (it.type === "task") {
      await sql`insert into tasks (user_id, title, day) values (${userId}, ${it.title}, ${it.date})`;
      out.push(it);
    } else if (it.type === "event") {
      await sql`insert into events (user_id, title, day, start_time, end_time, place, kind)
        values (${userId}, ${it.title}, ${it.date}, ${it.start}, ${it.end}, ${it.place}, ${it.kind ?? "personal"})`;
      out.push(it);
    } else if (it.type === "note") {
      await sql`insert into notes (user_id, text) values (${userId}, ${it.text})`;
      out.push(it);
    } else if (it.type === "expense") {
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from expenses where user_id = ${userId}`;
      if (n >= 20000) continue;
      await sql`insert into expenses (user_id, day, amount, category, note) values (${userId}, ${it.date}::date, ${it.amount}, ${it.category}, ${it.note})`;
      out.push(it);
    } else if (it.type === "shop") {
      const { added } = await addItems(userId, it.items);
      out.push({ ...it, added });
    }
  }
  return out;
}
