import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { newQuickKey } from "@/lib/quick";
import { widgetKeyHash } from "@/lib/widget";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

async function state(userId: string) {
  const sql = await db();
  const [r] = await sql<{ quick_key: string | null; quick_key_at: Date | null; quick_used_at: Date | null }[]>`
    select quick_key, quick_key_at, quick_used_at from users where id = ${userId}`;
  return { key: r?.quick_key ? { made: r.quick_key_at, used: r.quick_used_at } : null };
}

/** Whether there is an add key (never the key itself) and when it was last used. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await state(u.id), NO_STORE);
}

/** Makes a new add key, which replaces the old one. The key is in this answer only. */
export async function POST() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  const key = newQuickKey();
  await sql`update users set quick_key = ${widgetKeyHash(key)}, quick_key_at = now(), quick_used_at = null, quick_n = 0, quick_since = null where id = ${u.id}`;
  return Response.json({ ...(await state(u.id)), secret: key }, NO_STORE);
}

/** Turns quick add off: the old key stops working. */
export async function DELETE() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  await sql`update users set quick_key = null, quick_key_at = null, quick_used_at = null where id = ${u.id}`;
  return Response.json(await state(u.id), NO_STORE);
}
