import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { CAL_COLORS, eventsFromIcs } from "@/lib/calendars";
import { fetchCalendarText, normalizeCalendarUrl } from "@/lib/safeFetch";

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  // The link itself is a secret: send only its host back to the browser.
  const rows = await sql<{ id: string; name: string; url: string; color: string }[]>`
    select id, name, url, color from calendars where user_id = ${u.id} order by created_at`;
  return Response.json(rows.map((r) => ({ id: r.id, name: r.name, color: r.color, host: new URL(r.url).hostname })));
}

/** Link a calendar: the link is checked by reading it once before it is saved. */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const name = str(b.name, 40);
  const url = normalizeCalendarUrl(str(b.url, 2000));
  if (!name) return bad("Vpiši ime koledarja, npr. Google ali FOV.");
  if (!url) return bad("Povezava mora biti https:// ali webcal:// naslov koledarja (.ics).");
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from calendars where user_id = ${u.id}`;
  if (n >= 10) return bad("Največ 10 koledarjev.");
  let count = 0;
  try {
    const text = await fetchCalendarText(url.toString());
    if (!text.includes("BEGIN:VCALENDAR")) return bad("Na tej povezavi ni koledarja (.ics).");
    count = eventsFromIcs(text, name, new Date(Date.now() - 864e5), new Date(Date.now() + 30 * 864e5)).length;
  } catch (err) {
    return bad(`Koledarja ni bilo mogoče prebrati: ${(err as Error).message}.`);
  }
  const color = CAL_COLORS[n % CAL_COLORS.length];
  const [row] = await sql<{ id: string }[]>`
    insert into calendars (user_id, name, url, color) values (${u.id}, ${name}, ${url.toString()}, ${color}) returning id`;
  return Response.json({ id: row.id, name, color, host: url.hostname, upcoming: count });
}
