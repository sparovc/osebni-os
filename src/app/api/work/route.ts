import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, DAY_RE } from "@/lib/http";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const prevMonth = (m: string) => {
  const d = new Date(`${m}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

/**
 * { rate, dayHours, overrides }: the hourly rate (EUR) or null, the hours a work day counts (null = 8)
 * and the days changed by hand in ?month= and the month before (YYYY-MM-DD → hours, 0 = not at work).
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams.get("month") ?? "";
  const sql = await db();
  const [r] = await sql<
    { hourly_rate: string | null; work_day_hours: string | null }[]
  >`select hourly_rate, work_day_hours from users where id = ${u.id}`;
  const overrides: Record<string, number> = {};
  if (MONTH_RE.test(q)) {
    const rows = await sql<{ day: string; hours: string }[]>`
      select to_char(day, 'YYYY-MM-DD') as day, hours from work_hours
      where user_id = ${u.id} and to_char(day, 'YYYY-MM') in (${q}, ${prevMonth(q)})`;
    for (const x of rows) overrides[x.day] = Number(x.hours);
  }
  return Response.json({
    rate: r?.hourly_rate == null ? null : Number(r.hourly_rate),
    dayHours: r?.work_day_hours == null ? null : Number(r.work_day_hours),
    overrides,
  });
}

const parse = (v: unknown) =>
  v === null || v === "" || v === undefined
    ? null
    : Number(String(v).replace(",", "."));

/** { rate?: number | null, dayHours?: number | null } */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  if ("rate" in b) {
    const rate = parse(b.rate);
    if (rate !== null && !(rate > 0 && rate <= 500))
      return bad("Enter an hourly rate between 0 and 500 €.");
    const v = rate === null ? null : Math.round(rate * 100) / 100;
    await sql`update users set hourly_rate = ${v} where id = ${u.id}`;
  }
  if ("dayHours" in b) {
    const h = parse(b.dayHours);
    if (h !== null && !(h > 0 && h <= 24))
      return bad("A work day is between 0 and 24 hours.");
    const v = h === null ? null : Math.round(h * 100) / 100;
    await sql`update users set work_day_hours = ${v} where id = ${u.id}`;
  }
  const [r] = await sql<
    { hourly_rate: string | null; work_day_hours: string | null }[]
  >`select hourly_rate, work_day_hours from users where id = ${u.id}`;
  return Response.json({
    rate: r?.hourly_rate == null ? null : Number(r.hourly_rate),
    dayHours: r?.work_day_hours == null ? null : Number(r.work_day_hours),
  });
}

/** { day, hours }: change one day's hours (0 = not at work); hours null goes back to the usual day. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const day = typeof b.day === "string" && DAY_RE.test(b.day) ? b.day : null;
  if (!day) return bad("Invalid day.");
  const h = parse(b.hours);
  if (h !== null && !(h >= 0 && h <= 24))
    return bad("Hours must be between 0 and 24.");
  const sql = await db();
  if (h === null)
    await sql`delete from work_hours where user_id = ${u.id} and day = ${day}::date`;
  else {
    const [{ n }] = await sql<
      { n: number }[]
    >`select count(*)::int as n from work_hours where user_id = ${u.id}`;
    if (n >= 3000) return bad("Too many changed days stored.");
    await sql`insert into work_hours (user_id, day, hours) values (${u.id}, ${day}::date, ${Math.round(h * 100) / 100})
      on conflict (user_id, day) do update set hours = excluded.hours`;
  }
  return Response.json({
    day,
    hours: h === null ? null : Math.round(h * 100) / 100,
  });
}
