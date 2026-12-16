import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { pushConfigured, sendToUser } from "@/lib/push";

export const dynamic = "force-dynamic";

async function state(userId: string) {
  const sql = await db();
  const [u] = await sql<{ morning_push: boolean; brief_hour: number; remind_minutes: number | null }[]>`
    select morning_push, brief_hour, remind_minutes from users where id = ${userId}`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from push_subscriptions where user_id = ${userId}`;
  return {
    configured: pushConfigured(),
    publicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    devices: n,
    morningPush: u.morning_push,
    briefHour: u.brief_hour,
    remindMinutes: u.remind_minutes,
  };
}

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await state(u.id));
}

/**
 * { action: "subscribe", subscription } | { action: "unsubscribe", endpoint } | { action: "test" }
 * | { action: "settings", morningPush, briefHour, remindMinutes }
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();

  if (b.action === "subscribe") {
    const s = b.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    const endpoint = typeof s?.endpoint === "string" ? s.endpoint : "";
    const p256dh = typeof s?.keys?.p256dh === "string" ? s.keys.p256dh : "";
    const auth = typeof s?.keys?.auth === "string" ? s.keys.auth : "";
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return bad("Neveljavna naročnina.");
    await sql`
      insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (${endpoint}, ${u.id}, ${p256dh}, ${auth})
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`;
  } else if (b.action === "unsubscribe") {
    await sql`delete from push_subscriptions where endpoint = ${String(b.endpoint ?? "")} and user_id = ${u.id}`;
  } else if (b.action === "test") {
    const n = await sendToUser(u.id, { title: "Osebni OS", body: "Obvestila delujejo.", tag: "test" });
    if (!n) return bad("Nobena naprava ni prejela obvestila. Vklopi obvestila na tej napravi.");
  } else if (b.action === "settings") {
    const hour = Number(b.briefHour);
    const rem = b.remindMinutes === null || b.remindMinutes === "" ? null : Number(b.remindMinutes);
    if (!Number.isInteger(hour) || hour < 4 || hour > 12) return bad("Ura briefinga mora biti med 4 in 12.");
    if (rem !== null && ![5, 10, 15, 30, 60].includes(rem)) return bad("Neveljaven opomnik.");
    await sql`update users set morning_push = ${b.morningPush === true}, brief_hour = ${hour}, remind_minutes = ${rem} where id = ${u.id}`;
  } else {
    return bad("Neznano dejanje.");
  }
  return Response.json(await state(u.id));
}
