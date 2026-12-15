import ical from "node-ical";

export type CalEvent = {
  id: string;
  cal: string;
  title: string;
  start: string; // ISO instant, or YYYY-MM-DD for all-day
  end: string | null;
  allDay: boolean;
  location?: string;
};

export type CalSource = { name: string; url: string };

/** Every env var named CAL_<IME> is one calendar, e.g. CAL_GOOGLE, CAL_APPLE, CAL_FOV. */
export function calendarSources(env: Record<string, string | undefined> = process.env): CalSource[] {
  return Object.entries(env)
    .filter(([k, v]) => k.startsWith("CAL_") && v && v.trim())
    .map(([k, v]) => ({
      name: prettyName(k.slice(4)),
      url: v!.trim().replace(/^webcal:\/\//i, "https://"),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const serverTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function dayString(d: Date, tz?: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz || serverTz(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

type Tz = Date & { tz?: string; dateOnly?: boolean };

/** Parse one ICS text and return the instances that touch [from, to]. */
export function eventsFromIcs(text: string, cal: string, from: Date, to: Date): CalEvent[] {
  const data = ical.sync.parseICS(text);
  const out: CalEvent[] = [];
  for (const item of Object.values(data)) {
    if (!item || item.type !== "VEVENT") continue;
    // Overrides (RECURRENCE-ID) are applied by expandRecurringEvent on the parent.
    if ((item as { recurrenceid?: unknown }).recurrenceid && !(item as { rrule?: unknown }).rrule) continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(item, { from, to, expandOngoing: true });
    } catch {
      continue;
    }
    for (const inst of instances) {
      const s = inst.start as Tz;
      const e = (inst.end as Tz | undefined) ?? null;
      const allDay = Boolean(inst.isFullDay);
      const title =
        typeof inst.summary === "string"
          ? inst.summary
          : ((inst.summary as { val?: string } | undefined)?.val ?? "(brez naslova)");
      const loc = (inst.event as { location?: unknown }).location;
      out.push({
        id: `${cal}:${item.uid}:${s.toISOString()}`,
        cal,
        title,
        start: allDay ? dayString(s, s.tz) : s.toISOString(),
        end: e ? (allDay ? dayString(e, e.tz) : e.toISOString()) : null,
        allDay,
        location: typeof loc === "string" && loc ? loc : undefined,
      });
    }
  }
  return out;
}

export async function loadCalendars(days = 14) {
  const sources = calendarSources();
  const now = new Date();
  const from = new Date(now.getTime() - 24 * 3600e3);
  const to = new Date(now.getTime() + days * 24 * 3600e3);
  const errors: string[] = [];
  const lists = await Promise.all(
    sources.map(async (src) => {
      try {
        const res = await fetch(src.url, { next: { revalidate: 600 }, headers: { "User-Agent": "osebni-os" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return eventsFromIcs(await res.text(), src.name, from, to);
      } catch (err) {
        errors.push(`${src.name}: ${(err as Error).message}`);
        return [];
      }
    }),
  );
  const events = lists.flat().sort((a, b) => a.start.localeCompare(b.start));
  return { calendars: sources.map((s) => s.name), events, errors };
}

/** CAL_GOOGLE -> "Google", CAL_FOV -> "FOV" (short names stay as written). */
function prettyName(raw: string) {
  const s = raw.replace(/_/g, " ");
  return s.length <= 4 ? s : s.toLowerCase().replace(/^./, (c) => c.toUpperCase());
}
