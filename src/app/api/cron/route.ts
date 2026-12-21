import { db } from "@/lib/db";
import { getBrief, localNow } from "@/lib/brief";
import { loadUserEvents, TZ, zonedToUtc } from "@/lib/calendars";
import { pushConfigured, sendToUser } from "@/lib/push";
import { after } from "next/server";
import { newsAlerts, refreshNews } from "@/lib/news";
import { taskReminderAt } from "@/lib/reminders";
import { recheckDueAds } from "@/lib/garageDb";
import { recheckVinyl } from "@/lib/musicDb";
import { examLabel, reminderToday, shortDate } from "@/lib/study";
import { cleanStudyPrefs } from "@/lib/studyDb";
import { monthOf, reminderStage, sharesFor } from "@/lib/dca";
import { eurQuote, loadDca } from "@/lib/dcaDb";
import { refreshFuel } from "@/lib/fuelDb";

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
    // Garage: a few saved ads a run, each about once a day, only where the site let the server read it.
    try {
      await recheckDueAds();
    } catch {
      // tried again on the next run
    }
    // Vinyl wishlist: a few Discogs prices a run, each about once a day; push when one is under the user's price.
    try {
      await recheckVinyl();
    } catch {
      // tried again on the next run
    }
    // Fuel prices at Slovenian stations (goriva.si), about every 6 hours.
    await refreshFuel();
  });
  if (!pushConfigured())
    return Response.json({ skipped: "VAPID keys are not set" });
  // A dropped database connection (e.g. while Neon wakes up) is usually gone a moment later: one retry.
  // Sent notifications are marked, so a retry never sends one twice.
  try {
    return await run(req);
  } catch (e) {
    console.error("cron: first try failed", e);
    await new Promise((r) => setTimeout(r, 2000));
    try {
      return await run(req);
    } catch (e2) {
      console.error("cron: failed twice", e2);
      return Response.json(
        {
          error: `Failed twice: ${String((e2 as Error)?.message ?? e2).slice(0, 160)}`,
        },
        { status: 503 },
      );
    }
  }
}

async function run(req: Request) {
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
      task_remind_minutes: number | null;
    }[]
  >`
    select u.id, u.name, u.place, u.lat, u.lon, u.morning_push, u.brief_hour, u.evening_push, u.evening_hour, u.remind_minutes, u.task_remind_minutes from users u
    where (u.morning_push or u.evening_push or u.remind_minutes is not null or u.task_remind_minutes is not null
        or exists (select 1 from event_reminders r where r.user_id = u.id)
        or exists (select 1 from exams x where x.user_id = u.id and not x.done and x.day between current_date and current_date + 8)
        or exists (select 1 from dca_plans d where d.user_id = u.id and d.active))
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
      // Events: the user's own minutes for this event (null = no reminder), else the default.
      const own = new Map(
        (
          await sql<{ event_id: string; minutes: number | null }[]>`
            select event_id, minutes from event_reminders where user_id = ${u.id}`
        ).map((r) => [r.event_id, r.minutes]),
      );
      if (u.remind_minutes || [...own.values()].some(Boolean)) {
        const { events } = await loadUserEvents(u.id, 2);
        for (const e of events) {
          if (e.allDay) continue;
          const mins = own.has(e.id) ? own.get(e.id) : u.remind_minutes;
          if (!mins) continue;
          const t = new Date(e.start).getTime();
          const soon = Date.now() + (mins + 5) * 60e3; // 5 min slack for a 5-minute pinger
          if (t <= Date.now() || t > soon) continue;
          const rk = `rem:${u.id}:${e.id}`;
          if (!(await once(rk))) continue;
          const left = Math.max(1, Math.round((t - Date.now()) / 60e3));
          const ok = await sendToUser(u.id, {
            title: e.title,
            body: `${left >= 120 ? `In ${Math.round(left / 60)} h` : `In ${left} min`}, at ${hm(e.start)}${e.location ? ` · ${e.location}` : ""}`,
            tag: `rem-${e.id}`,
          });
          if (ok) reminders++;
          else await unmark(rk);
        }
      }
      if (u.task_remind_minutes) {
        const tasks = await sql<
          { id: string; title: string; day: string; time: string | null }[]
        >`
          select id, title, to_char(day, 'YYYY-MM-DD') as day, time from tasks
          where user_id = ${u.id} and not done and day between ${now.day}::date - 1 and ${now.day}::date + 2`;
        for (const t of tasks) {
          const at = taskReminderAt(t.day, t.time, u.task_remind_minutes);
          const due = t.time
            ? zonedToUtc(t.day, t.time).getTime()
            : at + 12 * 3600e3;
          if (Date.now() < at || Date.now() > Math.min(due, at + 3 * 3600e3))
            continue;
          const tk = `trem:${u.id}:${t.id}:${t.day}:${t.time ?? ""}`;
          if (!(await once(tk))) continue;
          const left = t.time
            ? Math.round(
                (zonedToUtc(t.day, t.time).getTime() - Date.now()) / 60e3,
              )
            : null;
          const ok = await sendToUser(u.id, {
            title: `Task: ${t.title}`,
            body:
              left === null
                ? t.day === now.day
                  ? "Due today"
                  : "Due tomorrow"
                : `Due ${left >= 120 ? `in ${Math.round(left / 60)} h` : `in ${Math.max(1, left)} min`}, at ${t.time}`,
            tag: `task-${t.id}`,
            url: "/#tasks",
          });
          if (ok) reminders++;
          else await unmark(tk);
        }
      }
      // Exams and hand-ins: 7 and 1 day before (the user's choice), during the day.
      if (now.hour >= 8 && now.hour < 22) {
        const exams = await sql<
          { id: string; title: string; day: string; time: string | null; place: string | null; course: string | null; short: string | null; study_prefs: unknown }[]
        >`
          select x.id, x.title, to_char(x.day, 'YYYY-MM-DD') as day, x.time, x.place, c.name as course, c.short, us.study_prefs
          from exams x left join courses c on c.id = x.course_id join users us on us.id = x.user_id
          where x.user_id = ${u.id} and not x.done and x.day between ${now.day}::date and ${now.day}::date + 7`;
        for (const x of exams) {
          const d = reminderToday(x.day, now.day, cleanStudyPrefs(x.study_prefs).remind);
          if (d === null || d === 0) continue;
          const xk = `exam:${u.id}:${x.id}:${x.day}:${d}`;
          if (!(await once(xk))) continue;
          const ok = await sendToUser(u.id, {
            title: examLabel(x, x.course ? { name: x.course, short: x.short } : null),
            body: `${d === 1 ? "Tomorrow" : `In ${d} days, ${shortDate(x.day)}`}${x.time ? ` at ${x.time}` : ""}${x.place ? ` · ${x.place}` : ""}`,
            tag: `exam-${x.id}`,
            url: "/#study",
          });
          if (ok) reminders++;
          else await unmark(xk);
        }
      }
      // Monthly ETF buys: on the plan's day (or the two days after), and a nudge 3 to 5 days late.
      if (now.hour >= 9 && now.hour < 22) {
        for (const p of await loadDca(u.id, false)) {
          const stage = reminderStage(p, now.day, new Set(p.log.map((l) => l.month)));
          if (!stage) continue;
          const dk = `dca:${p.id}:${monthOf(now.day)}:${stage}`;
          if (!(await once(dk))) continue;
          const q = await eurQuote(p.symbol);
          const units = sharesFor(p.amount, q?.price ?? null);
          const ok = await sendToUser(u.id, {
            title: stage === 1 ? `Monthly buy: ${p.name}` : `Still to buy: ${p.name}`,
            body: [
              `€${p.amount.toFixed(2)} ${stage === 1 ? "today" : `(${p.late} days late)`}`,
              q ? `€${q.price.toFixed(2)} a unit` : null,
              units ? `≈${units} units` : null,
            ]
              .filter(Boolean)
              .join(" · "),
            tag: `dca-${p.id}`,
            url: "/#markets/portfolio",
          });
          if (ok) reminders++;
          else await unmark(dk);
        }
      }
    } catch {
      // One user's broken calendar must not stop the others.
    }
  }
  await sql`delete from sent_notifications where created_at < now() - interval '3 days'`;
  await sql`delete from event_reminders where created_at < now() - interval '180 days'`;
  return Response.json({ users: users.length, briefs, evenings, reminders });
}
