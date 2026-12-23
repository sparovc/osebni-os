import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { newWidgetKey, widgetKeyHash } from "@/lib/widget";
import { WIDGET_SCRIPT_VERSION } from "@/lib/widgetScript";

export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

async function state(userId: string) {
  const sql = await db();
  const [r] = await sql<{ widget_key: string | null; widget_key_at: Date | null; widget_used_at: Date | null; widget_script: number | null; app_badge: boolean }[]>`
    select widget_key, widget_key_at, widget_used_at, widget_script, app_badge from users where id = ${userId}`;
  return {
    // script: the version of the script the widgets last ran (null: older than versions); latest: the newest.
    key: r?.widget_key ? { made: r.widget_key_at, used: r.widget_used_at, script: r.widget_script, latest: WIDGET_SCRIPT_VERSION } : null,
    badge: r?.app_badge ?? true,
  };
}

/** Whether there is a widget key (never the key itself) and whether the app's icon shows a count. */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await state(u.id), NO_STORE);
}

/** Makes a new widget key, which replaces the old one. The key is in this answer only. */
export async function POST() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  const key = newWidgetKey();
  await sql`update users set widget_key = ${widgetKeyHash(key)}, widget_key_at = now(), widget_used_at = null, widget_script = null where id = ${u.id}`;
  return Response.json({ ...(await state(u.id)), secret: key }, NO_STORE);
}

/** Turns the widget key off: widgets stop updating. */
export async function DELETE() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  await sql`update users set widget_key = null, widget_key_at = null, widget_used_at = null, widget_script = null where id = ${u.id}`;
  return Response.json(await state(u.id), NO_STORE);
}

/** { badge: boolean }: the count of tasks due on the app's icon, on or off. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.badge !== "boolean") return bad("badge must be true or false.");
  const sql = await db();
  await sql`update users set app_badge = ${b.badge} where id = ${u.id}`;
  return Response.json(await state(u.id), NO_STORE);
}
