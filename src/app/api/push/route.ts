import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body } from "@/lib/http";
import { pushConfigured, sendToUser } from "@/lib/push";
import { EVENT_REMINDERS, TASK_REMINDERS } from "@/lib/reminders";

export const dynamic = "force-dynamic";

async function state(userId: string) {
  const sql = await db();
  const [u] = await sql<
    {
      morning_push: boolean;
      brief_hour: number;
      evening_push: boolean;
      evening_hour: number;
      remind_minutes: number | null;
      task_remind_minutes: number | null;
    }[]
  >`
    select morning_push, brief_hour, evening_push, evening_hour, remind_minutes, task_remind_minutes from users where id = ${userId}`;
  const [{ n }] = await sql<
    { n: number }[]
  >`select count(*)::int as n from push_subscriptions where user_id = ${userId}`;
  return {
    configured: pushConfigured(),
    publicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    devices: n,
    morningPush: u.morning_push,
    briefHour: u.brief_hour,
    eveningPush: u.evening_push,
    eveningHour: u.evening_hour,
    remindMinutes: u.remind_minutes,
    taskRemindMinutes: u.task_remind_minutes,
  };
}

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await state(u.id));
}

/**
 * { action: "subscribe", subscription } | { action: "unsubscribe", endpoint } | { action: "test" }
 * | { action: "settings", morningPush, briefHour, eveningPush?, eveningHour?, remindMinutes, taskRemindMinutes? }
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();

  if (b.action === "subscribe") {
    const s = b.subscription as
      | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
      | undefined;
    const endpoint = typeof s?.endpoint === "string" ? s.endpoint : "";
    const p256dh = typeof s?.keys?.p256dh === "string" ? s.keys.p256dh : "";
    const auth = typeof s?.keys?.auth === "string" ? s.keys.auth : "";
    if (
      !/^https:\/\//.test(endpoint) ||
      endpoint.length > 1000 ||
      !p256dh ||
      !auth
    )
      return bad("Invalid subscription.");
    await sql`
      insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (${endpoint}, ${u.id}, ${p256dh}, ${auth})
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`;
  } else if (b.action === "unsubscribe") {
    await sql`delete from push_subscriptions where endpoint = ${String(b.endpoint ?? "")} and user_id = ${u.id}`;
  } else if (b.action === "test") {
    const n = await sendToUser(u.id, {
      title: "Personal OS",
      body: "Notifications work.",
      tag: "test",
    });
    if (!n)
      return bad(
        "No device received it. Turn on notifications on this device.",
      );
  } else if (b.action === "settings") {
    const hour = Number(b.briefHour);
    const rem =
      b.remindMinutes === null || b.remindMinutes === ""
        ? null
        : Number(b.remindMinutes);
    if (!Number.isInteger(hour) || hour < 4 || hour > 12)
      return bad("Briefing hour must be between 4 and 12.");
    if (rem !== null && !EVENT_REMINDERS.includes(rem))
      return bad("Invalid reminder.");
    if (b.taskRemindMinutes !== undefined) {
      const tr =
        b.taskRemindMinutes === null || b.taskRemindMinutes === ""
          ? null
          : Number(b.taskRemindMinutes);
      if (tr !== null && !TASK_REMINDERS.includes(tr))
        return bad("Invalid task reminder.");
      await sql`update users set task_remind_minutes = ${tr} where id = ${u.id}`;
    }
    const eve = b.eveningHour === undefined ? null : Number(b.eveningHour);
    if (eve !== null && (!Number.isInteger(eve) || eve < 16 || eve > 23))
      return bad("Evening hour must be between 16 and 23.");
    await sql`update users set morning_push = ${b.morningPush === true}, brief_hour = ${hour}, remind_minutes = ${rem} where id = ${u.id}`;
    if (typeof b.eveningPush === "boolean")
      await sql`update users set evening_push = ${b.eveningPush} where id = ${u.id}`;
    if (eve !== null)
      await sql`update users set evening_hour = ${eve} where id = ${u.id}`;
  } else {
    return bad("Unknown action.");
  }
  return Response.json(await state(u.id));
}
