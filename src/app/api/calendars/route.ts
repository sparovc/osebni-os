import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str } from "@/lib/http";
import { CAL_COLORS, eventsFromIcs, looksLikeDeadlines, looksLikeMoodleFile, syncDeadlines } from "@/lib/calendars";
import { fetchCalendarText, normalizeCalendarUrl } from "@/lib/safeFetch";

export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const sql = await db();
  // The link itself is a secret: send only its host back to the browser.
  const rows = await sql<{ id: string; name: string; url: string; color: string; kind: string; local_times: boolean }[]>`
    select id, name, url, color, kind, local_times from calendars where user_id = ${u.id} order by created_at`;
  return Response.json(rows.map((r) => ({ id: r.id, name: r.name, color: r.color, kind: r.kind, host: hostOf(r.url), localTimes: r.local_times })));
}

const FILE_MAX = 2 * 1024 * 1024;
const hostOf = (url: string) => (url.startsWith("file:") ? "uploaded file" : new URL(url).hostname);

/**
 * Link a calendar: the link is checked by reading it once before it is saved.
 * kind "tasks" turns its items into tasks with a due date (Moodle links are detected automatically).
 * Instead of a link, the body can carry the text of an .ics file ("ics" + "fileName"): a snapshot that doesn't update.
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const name = str(b.name, 40);
  if (!name) return bad("Enter a calendar name, e.g. Google or School.");
  const file = typeof b.ics === "string" ? b.ics : null;
  const url = file === null ? normalizeCalendarUrl(str(b.url, 2000)) : null;
  if (file === null && !url) return bad("The link must be an https:// or webcal:// calendar address (.ics).");
  if (file !== null && file.length > FILE_MAX) return bad("The file is too large (max 2 MB).");
  const stored = url ? url.toString() : `file:${str(b.fileName, 120) || "calendar.ics"}`;
  const kind = b.kind === "tasks" || b.kind === "events" ? b.kind : looksLikeDeadlines(stored) || (file !== null && looksLikeMoodleFile(file)) ? "tasks" : "events";
  const sql = await db();
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from calendars where user_id = ${u.id}`;
  if (n >= 10) return bad("At most 10 calendars.");
  let count = 0;
  try {
    const text = file ?? (await fetchCalendarText(stored));
    if (!text.includes("BEGIN:VCALENDAR")) return bad(file !== null ? "This is not a calendar (.ics) file." : "There is no calendar (.ics) at this link.");
    count = eventsFromIcs(text, name, new Date(Date.now() - 864e5), new Date(Date.now() + (kind === "tasks" ? 180 : 30) * 864e5)).length;
  } catch (err) {
    const msg = (err as Error).message;
    const hint = /HTTP 40[13]/.test(msg) ? " The server refused us. Check the link, or download the .ics file and upload it below." : "";
    return bad(`Could not read the calendar: ${msg}.${hint}`);
  }
  const color = CAL_COLORS[n % CAL_COLORS.length];
  const [row] = await sql<{ id: string }[]>`
    insert into calendars (user_id, name, url, ics, color, kind) values (${u.id}, ${name}, ${stored}, ${file}, ${color}, ${kind}) returning id`;
  if (kind === "tasks") await syncDeadlines(u.id, true).catch(() => {});
  return Response.json({ id: row.id, name, color, kind, host: hostOf(stored), upcoming: count });
}
