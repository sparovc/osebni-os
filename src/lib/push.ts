import * as webpush from "web-push";
import { db } from "./db";

export function pushConfigured() {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

let ready = false;
function setup() {
  if (ready || !pushConfigured()) return pushConfigured();
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );
  ready = true;
  return true;
}

export type PushMessage = { title: string; body: string; url?: string; tag?: string };

/** Sends to every device of the user; removes devices whose subscription has ended. Returns how many got it. */
export async function sendToUser(userId: string, msg: PushMessage) {
  if (!setup()) return 0;
  const sql = await db();
  const subs = await sql<{ endpoint: string; p256dh: string; auth: string }[]>`
    select endpoint, p256dh, auth from push_subscriptions where user_id = ${userId}`;
  if (!subs.length) return 0;
  // The number on the app's icon (tasks overdue or due today), updated with every notification.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());
  const [b] = await sql<{ badge_on: boolean; n: number }[]>`
    select u.app_badge as badge_on, (select count(*)::int from tasks t where t.user_id = u.id and not t.done and t.day is not null and t.day <= ${today}::date) as n
    from users u where u.id = ${userId}`;
  const badge = b?.badge_on ? b.n : undefined;
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: msg.title, body: msg.body.slice(0, 900), url: msg.url ?? "/", tag: msg.tag, badge }),
          { TTL: 60 * 60, urgency: "normal" },
        );
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sql`delete from push_subscriptions where endpoint = ${s.endpoint}`;
      }
    }),
  );
  return sent;
}
