import { db } from "@/lib/db";
import { getBrief, localNow } from "@/lib/brief";
import { loadUserEvents, TZ } from "@/lib/calendars";
import { pushConfigured, sendToUser } from "@/lib/push";
import { after } from "next/server";
import { newsAlerts, refreshNews } from "@/lib/news";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Marks a notification as sent; false if it already was (so nothing is sent twice). */
async function once(key: string) {
  const sql = await db();
  const r =
    await sql`insert into sent_notifications (key) values (${key}) on conflict do nothing returning key`;
  return r.length > 0;
}

/** A send that reached no device is tried again on the next run. */
async function unmark(key: string) {
  const sql = await db();
  await sql`delete from sent_notifications where key = ${key}`;
}

const hm = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

/**
 * Sends morning briefings, evening briefings (about tomorrow) and event reminders.
 * Vercel's daily cron calls it with ?morning=all (Hobby plan: once a day). For reminders and an exact
 * morning hour, an outside service (e.g. cron-job.org) can call it every 5 minutes.
 * Needs the header Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  // News: read the feeds (at most every 10 minutes) and send alerts, after the answer.
  after(async () => {
    try {
      await refreshNews();
      await newsAlerts();
    } catch {
      // the feeds are tried again on the next run
    }
  });
  if (!pushConfigured())
    return Response.json({ skipped: "VAPID keys are not set" });
  const sql = await db();
  // Vercel's daily run (?morning=all) sends every briefing at once. When an outside pinger has run in
  // the last hour, it already sends each briefing at the user's own hour, so the daily run must not.
  let forceMorning = new URL(req.url).searchParams.get("morning") === "all";
  if (forceMorning) {
    const [p] =
      await sql`select 1 from sent_notifications where key = 'pinger' and created_at > now() - interval '1 hour'`;
    if (p) forceMorning = false;
  } else {
    await sql`insert into sent_notifications (key) values ('pinger') on conflict (key) do update set created_at = now()`;
  }
  const now = localNow();
  const users = await sql<
    {
      id: string;
      name: string;
      place: string;
      lat: number;
      lon: number;
      morning_push: boolean;
      brief_hour: number;
      evening_push: boolean;
      evening_hour: number;
      remind_minutes: number | null;
    }[]
  >`
    select u.id, u.name, u.place, u.lat, u.lon, u.morning_push, u.brief_hour, u.evening_push, u.evening_hour, u.remind_minutes from users u
    where (u.morning_push or u.evening_push or u.remind_minutes is not null)
      and exists (select 1 from push_subscriptions p where p.user_id = u.id)`;

  let briefs = 0,
    evenings = 0,
    reminders = 0;
  for (const u of users) {
    try {
      const mk = `morning:${u.id}:${now.day}`;
      if (
        u.morning_push &&
        (forceMorning || now.hour >= u.brief_hour) &&
        now.hour < 22 &&
        (await once(mk))
      ) {
        const b = await getBrief(u, { refresh: true });
        if (
          await sendToUser(u.id, {
            title: "Morning briefing",
            body: b.text,
            tag: "brief",
          })
        )
          briefs++;
        else await unmark(mk);
      }
      // The evening briefing needs the outside pinger (Vercel Hobby runs only once a day, in the morning).
      const ek = `evening:${u.id}:${now.day}`;
      if (
        u.evening_push &&
        !forceMorning &&
        now.hour >= u.evening_hour &&
        (await once(ek))
      ) {
        const b = await getBrief(u, { refresh: true, for: "tomorrow" });
        if (
          await sendToUser(u.id, {
            title: "Tomorrow",
            body: b.text,
            tag: "evening",
          })
        )
          evenings++;
        else await unmark(ek);
      }
      if (u.remind_minutes) {
        const { events } = await loadUserEvents(u.id, 1);
        const soon = Date.now() + (u.remind_minutes + 5) * 60e3; // 5 min slack for a 5-minute pinger
        for (const e of events) {
          if (e.allDay) continue;
          const t = new Date(e.start).getTime();
          if (t <= Date.now() || t > soon) continue;
          const rk = `rem:${u.id}:${e.id}`;
          if (!(await once(rk))) continue;
          const mins = Math.max(1, Math.round((t - Date.now()) / 60e3));
          const ok = await sendToUser(u.id, {
            title: e.title,
            body: `In ${mins} min, at ${hm(e.start)}${e.location ? ` · ${e.location}` : ""}`,
            tag: `rem-${e.id}`,
          });
          if (ok) reminders++;
          else await unmark(rk);
        }
      }
    } catch {
      // One user's broken calendar must not stop the others.
    }
  }
  await sql`delete from sent_notifications where created_at < now() - interval '3 days'`;
  return Response.json({ users: users.length, briefs, evenings, reminders });
}
