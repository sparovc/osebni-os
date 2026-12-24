import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, optDay, optTime, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { cleanPack, cleanTrack, DIFFS, endTime, GEAR_STARTER, fold, isKind, mergePack, parsePeakList, parseWhen, tripMinutes, tripStart, type Diff, type Kind, type PackItem } from "@/lib/hills";
import { loadHills, makePack, ownPeak, ownRoute } from "@/lib/hillsDb";
import { parseHribi } from "@/lib/hribi";
import { findPeaks } from "@/lib/peaks";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

const LIMITS = { peaks: 500, routes: 30, climbs: 2000, trips: 50, gear: 150 };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(new Date());

/** A number in a range, null when empty, undefined when it's neither. "12,5" works too. */
function num(v: unknown, max: number, whole = true): number | null | undefined {
  if (v == null || v === "") return null;
  const x = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  if (!Number.isFinite(x) || x < 0 || x > max) return undefined;
  return whole ? Math.round(x) : Math.round(x * 10) / 10;
}
type Fields = Record<string, unknown>;

function peakFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "name" in b) {
    out.name = str(b.name, 80);
    if (!out.name) return "Give the summit a name.";
  }
  if ("ele" in b) {
    const e = num(b.ele, 8849);
    if (e === undefined) return "Height should be metres, like 2132.";
    out.ele = e;
  }
  for (const [k, max] of [["lat", 90], ["lon", 180]] as const)
    if (k in b) {
      const v = b[k] == null || b[k] === "" ? null : Number(b[k]);
      if (v != null && !(Math.abs(v) <= max)) return "The position isn't right.";
      out[k] = v;
    }
  if ("wish" in b) out.wish = b.wish === true;
  if ("before" in b) {
    const v = num(b.before, 999);
    if (v == null) return "How many times? Use a number.";
    out.before = v;
  }
  if ("note" in b) out.note = str(b.note, 1000) || null;
  if ("hribi" in b) {
    const t = str(b.hribi, 1000);
    out.hribi = t ? parseHribi(t) : null;
    if (t && !out.hribi) return "hribi.net: paste the link to the summit's page there, like https://www.hribi.net/gora/stol/11/53.";
  }
  return out;
}

/** The start's position, when both numbers are right. */
function startAt(b: Fields): Fields {
  const ok = (v: unknown, max: number) => v != null && v !== "" && Math.abs(Number(v)) <= max;
  const at = ok(b.start_lat, 90) && ok(b.start_lon, 180);
  return { start_lat: at ? Number(b.start_lat) : null, start_lon: at ? Number(b.start_lon) : null };
}
/** Where a trip starts and what kind of path it takes. */
const tripFields = (b: Fields): Fields => ({
  ...("start_name" in b ? { start_name: str(b.start_name, 80) || null, ...startAt(b) } : {}),
  ...("kind" in b ? { kind: isKind(b.kind) ? b.kind : null } : {}),
});

function routeFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "name" in b) out.name = str(b.name, 120) || (str(b.start_name, 80) ? `From ${str(b.start_name, 80)}` : "");
  if (out.name === "") return "Give the route a name or a start.";
  if ("start_name" in b) out.start_name = str(b.start_name, 80) || null;
  const nums: [string, number, boolean, string][] = [
    ["start_ele", 6000, true, "The start's height should be metres."],
    ["km", 300, false, "Length should be kilometres, like 12.5."],
    ["up", 9000, true, "Climb should be metres, like 1546."],
    ["minutes", 2880, true, "Time to the top isn't right."],
  ];
  for (const [k, max, whole, msg] of nums)
    if (k in b) {
      const v = num(b[k], max, whole);
      if (v === undefined) return msg;
      out[k] = v || null;
    }
  if ("start_lat" in b || "start_lon" in b) Object.assign(out, startAt(b));
  if ("km_est" in b) out.km_est = b.km_est === true;
  if ("difficulty" in b) out.difficulty = DIFFS.includes(b.difficulty as Diff) ? b.difficulty : null;
  if ("kind" in b) out.kind = isKind(b.kind) ? b.kind : null;
  if ("gear" in b) out.gear = str(b.gear, 300) || null;
  if ("note" in b) out.note = str(b.note, 1000) || null;
  if ("link" in b) {
    const l = str(b.link, 500);
    const u = l ? normalizeCalendarUrl(l) : null;
    if (l && !u) return "The link must start with https://.";
    out.link = u?.toString() ?? null;
  }
  if ("track" in b) out.track = b.track == null ? null : cleanTrack(b.track);
  return out;
}

function climbFields(b: Fields, partial: boolean): Fields | string {
  const out: Fields = {};
  if (!partial || "when" in b) {
    const w = parseWhen(str(b.when, 20), today());
    if (!w) return "When? A date (12. 7. 2024), a month (7/2024) or a year (2024), not in the future.";
    Object.assign(out, w);
  }
  for (const [k, max, whole] of [["km", 300, false], ["up", 9000, true], ["minutes", 2880, true]] as const)
    if (k in b) {
      const v = num(b[k], max, whole);
      if (v === undefined) return "Length, climb and time should be numbers.";
      out[k] = v || null;
    }
  if ("with_who" in b) out.with_who = str(b.with_who, 120) || null;
  if ("note" in b) out.note = str(b.note, 1000) || null;
  return out;
}

/** { peaks, trips, gear, ai } */
export async function GET() {
  const u = await requireUser();
  if (u instanceof Response) return u;
  return Response.json(await loadHills(u.id));
}

/**
 * { type: "peak", name, ele?, lat?, lon?, wish?, before?, when? } (when: logs a climb at once)
 * · { type: "route", peak_id, …fields } · { type: "climb", peak_id, route_id?, when, … }
 * · { type: "list", text } (pasted summits) · { type: "trip", peak_id, route_id?, day, start_time?, start_name?, start_lat?,
 * start_lon?, kind?, calendar? }
 * · { type: "pack", id, ai? } (the packing list again) · { type: "gear", name | names, own? } · { type: "gearStarter" }
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  const count = async (table: string) => (await sql<{ n: number }[]>`select count(*)::int as n from ${sql(table)} where user_id = ${u.id}`)[0].n;

  if (b.type === "peak") {
    if ((await count("hill_peaks")) >= LIMITS.peaks) return bad(`At most ${LIMITS.peaks} summits.`);
    const f = peakFields(b, false);
    if (typeof f === "string") return bad(f);
    let climb: Fields | null = null;
    if (str(b.when, 20)) {
      const c = climbFields({ when: b.when }, false);
      if (typeof c === "string") return bad(c);
      climb = c;
    }
    // The same summit again: the one that's there gets the climb or the wish.
    const same = (await sql`select id, name, ele from hill_peaks where user_id = ${u.id}`).find(
      (p) => fold(p.name) === fold(f.name as string) && (p.ele == null || f.ele == null || Math.abs(p.ele - (f.ele as number)) <= 30),
    );
    let id = same?.id as string | undefined;
    if (id) {
      if (f.wish) await sql`update hill_peaks set wish = true where id = ${id}`;
      if (f.before) await sql`update hill_peaks set before = before + ${f.before as number} where id = ${id}`;
    } else [{ id }] = await sql<{ id: string }[]>`insert into hill_peaks ${sql({ ...f, user_id: u.id })} returning id`;
    if (climb) await sql`insert into hill_climbs ${sql({ ...climb, user_id: u.id, peak_id: id! })}`;
    return Response.json({ ...(await loadHills(u.id)), id });
  }

  if (b.type === "list") {
    const { peaks, bad: lines } = parsePeakList(str(b.text, 20_000), today());
    if (!peaks.length) return bad("Nothing to add: one summit per line.");
    if ((await count("hill_peaks")) + peaks.length > LIMITS.peaks) return bad(`At most ${LIMITS.peaks} summits.`);
    const have = await sql`select id, name, ele from hill_peaks where user_id = ${u.id}`;
    const unknown: string[] = [];
    for (const p of peaks) {
      const known = findPeaks(p.name, { near: [u.lat, u.lon], ele: p.ele, exact: true })[0];
      if (!known && p.ele == null) unknown.push(p.name);
      const row = { name: known?.name ?? p.name, ele: known?.ele ?? p.ele, lat: known?.lat ?? null, lon: known?.lon ?? null };
      let id = have.find((h) => fold(h.name) === fold(row.name) && (h.ele == null || row.ele == null || Math.abs(h.ele - row.ele) <= 30))?.id as string | undefined;
      if (id) await sql`update hill_peaks set before = before + ${p.before} where id = ${id}`;
      else {
        [{ id }] = await sql<{ id: string }[]>`insert into hill_peaks ${sql({ ...row, before: p.before, user_id: u.id })} returning id`;
        have.push({ id, name: row.name, ele: row.ele } as never);
      }
      if (p.climbs.length) await sql`insert into hill_climbs ${sql(p.climbs.map((c) => ({ ...c, user_id: u.id, peak_id: id! })))}`;
    }
    return Response.json({ ...(await loadHills(u.id)), added: peaks.length, badLines: lines, unknown });
  }

  if (b.type === "gear") {
    const names = (Array.isArray(b.names) ? b.names : str(b.name, 4000).split(/[\n;,]+/)).map((x) => str(x, 80)).filter(Boolean).slice(0, 60);
    if (!names.length) return bad("Write what you have.");
    if ((await count("hill_gear")) + names.length > LIMITS.gear) return bad(`At most ${LIMITS.gear} pieces of gear.`);
    const t0 = Date.now();
    await sql`insert into hill_gear ${sql(names.map((name, i) => ({ user_id: u.id, name, own: b.own !== false, created_at: new Date(t0 + i) })))}`;
    return Response.json(await loadHills(u.id));
  }
  if (b.type === "gearStarter") {
    const have = new Set((await sql`select name from hill_gear where user_id = ${u.id}`).map((g) => fold(g.name)));
    const add = GEAR_STARTER.filter((g) => !have.has(fold(g)));
    const t0 = Date.now();
    if (add.length) await sql`insert into hill_gear ${sql(add.map((name, i) => ({ user_id: u.id, name, own: false, created_at: new Date(t0 + i) })))}`;
    return Response.json(await loadHills(u.id));
  }

  if (b.type === "pack") {
    if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown trip.");
    const [t] = await sql`select id, peak_id, route_id, kind, to_char(day, 'YYYY-MM-DD') as day, pack, tip from hill_trips where id = ${b.id} and user_id = ${u.id}`;
    const p = t && (await ownPeak(sql, u.id, t.peak_id));
    if (!p) return bad("Unknown trip.", 404);
    const r = await packFor(sql, u.id, p, t.route_id, t.kind, t.day, b.ai === true);
    if (r.aiFailed) return bad("The AI isn't available right now. Try again in a minute.", 502);
    await sql`update hill_trips set pack = ${sql.json(mergePack(t.pack as PackItem[], r.items) as never)}, tip = ${r.tip ?? t.tip} where id = ${t.id}`;
    return Response.json(await loadHills(u.id));
  }

  const p = await ownPeak(sql, u.id, b.peak_id);
  if (!p) return bad("Unknown summit.", 404);
  if (b.type === "route") {
    const f = routeFields(b, false);
    if (typeof f === "string") return bad(f);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from hill_routes where peak_id = ${p.id}`;
    if (n >= LIMITS.routes) return bad(`At most ${LIMITS.routes} routes to one summit.`);
    const [r] = await sql`insert into hill_routes ${sql({ ...f, track: f.track ? sql.json(f.track as never) : null, user_id: u.id, peak_id: p.id } as never)} returning id`;
    return Response.json({ ...(await loadHills(u.id)), id: r.id });
  }
  const route = b.route_id ? await ownRoute(sql, u.id, b.route_id, p.id) : null;
  if (b.route_id && !route) return bad("Unknown route.", 404);
  if (b.type === "climb") {
    const f = climbFields(b, false);
    if (typeof f === "string") return bad(f);
    if ((await count("hill_climbs")) >= LIMITS.climbs) return bad(`At most ${LIMITS.climbs} climbs.`);
    await sql`insert into hill_climbs ${sql({ ...f, user_id: u.id, peak_id: p.id, route_id: route?.id ?? null })}`;
    // Climbed: it's no longer a wish, and the trip planned for it is done.
    if (b.keepWish !== true) await sql`update hill_peaks set wish = false where id = ${p.id}`;
    if (typeof b.trip_id === "string" && UUID_RE.test(b.trip_id)) await sql`delete from hill_trips where id = ${b.trip_id} and user_id = ${u.id}`;
    return Response.json(await loadHills(u.id));
  }
  if (b.type === "trip") {
    const day = optDay(b.day);
    const start = optTime(b.start_time);
    if (!day || day < today()) return bad("Pick a day from today on.");
    if (start === undefined) return bad("Time must look like 07:00.");
    if ((await count("hill_trips")) >= LIMITS.trips) return bad(`At most ${LIMITS.trips} planned trips.`);
    const own = { start_name: null, start_lat: null, start_lon: null, kind: null, ...tripFields(b) } as { start_name: string | null; start_lat: number | null; start_lon: number | null; kind: Kind | null };
    const pack = await packFor(sql, u.id, p, route?.id ?? null, own.kind, day, false);
    let event: string | null = null;
    if (b.calendar === true) {
      const end = start ? endTime(start, route ? tripMinutes(route) : null) : null;
      const [e] = await sql`insert into events (user_id, title, day, start_time, end_time, place, kind)
        values (${u.id}, ${`Hike: ${p.name}`}, ${day}, ${start}, ${end}, ${tripStart(own, route)?.name || null}, 'personal') returning id`;
      event = e.id;
    }
    const [t] = await sql`insert into hill_trips ${sql({ user_id: u.id, peak_id: p.id, route_id: route?.id ?? null, ...own, day, start_time: start, pack: sql.json(pack.items) as never, event_id: event })} returning id`;
    return Response.json({ ...(await loadHills(u.id)), id: t.id });
  }
  return bad("Unknown type.");
}

async function packFor(sql: Awaited<ReturnType<typeof db>>, userId: string, peak: NonNullable<Awaited<ReturnType<typeof ownPeak>>>, routeId: string | null, kind: Kind | null, day: string, ai: boolean) {
  const [route, gear, me] = await Promise.all([
    ownRoute(sql, userId, routeId),
    sql`select id, name, own from hill_gear where user_id = ${userId}`,
    sql`select food_avoid from users where id = ${userId}`,
  ]);
  return makePack({ peak, route, kind, day, gear: gear as never, ai, avoid: me[0]?.food_avoid ?? "" });
}

/** { type: "peak" | "route" | "climb" | "trip" | "gear", id, …fields } */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  if (typeof b.id !== "string" || !UUID_RE.test(b.id)) return bad("Unknown item.");
  const sql = await db();
  const save = async (table: string, f: Fields | string) => {
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update ${sql(table)} set ${sql(f as never)} where id = ${b.id as string} and user_id = ${u.id} returning id`;
    return r.length ? Response.json(await loadHills(u.id)) : bad("Unknown item.", 404);
  };
  if (b.type === "peak") return save("hill_peaks", peakFields(b, true));
  if (b.type === "route") {
    const f = routeFields(b, true);
    if (typeof f !== "string" && f.track) f.track = sql.json(f.track as never);
    return save("hill_routes", f);
  }
  if (b.type === "climb") {
    const f = climbFields(b, true);
    if (typeof f !== "string" && "route_id" in b) f.route_id = b.route_id ? ((await ownRoute(sql, u.id, b.route_id))?.id ?? null) : null;
    return save("hill_climbs", f);
  }
  if (b.type === "gear") {
    const f: Fields = {};
    if ("name" in b) f.name = str(b.name, 80);
    if (f.name === "") return bad("Write what it is.");
    if ("own" in b) f.own = b.own === true;
    return save("hill_gear", f);
  }
  if (b.type === "trip") {
    if ("pack" in b) {
      const pack = cleanPack(b.pack);
      return save("hill_trips", pack ? { pack: sql.json(pack as never) } : "Nothing to change.");
    }
    // Another day, time, route, start or kind of path: the calendar event follows, and so does the packing list.
    const day = optDay(b.day), time = optTime(b.start_time);
    if (!day || day < today()) return bad("Pick a day from today on.");
    if (time === undefined) return bad("Time must look like 07:00.");
    const [old] = await sql`select peak_id, route_id, kind, to_char(day, 'YYYY-MM-DD') as day, pack from hill_trips where id = ${b.id} and user_id = ${u.id}`;
    const p = old && (await ownPeak(sql, u.id, old.peak_id));
    if (!p) return bad("Unknown trip.", 404);
    const route = await ownRoute(sql, u.id, "route_id" in b ? b.route_id : old.route_id, p.id);
    if ("route_id" in b && b.route_id && !route) return bad("Unknown route.", 404);
    const f: Fields = { day, start_time: time, route_id: route?.id ?? null, ...tripFields(b) };
    const kind = ("kind" in f ? f.kind : old.kind) as Kind | null;
    if (f.route_id !== old.route_id || kind !== old.kind) {
      const pack = await packFor(sql, u.id, p, route?.id ?? null, kind, day, false);
      f.pack = sql.json(mergePack(old.pack as PackItem[], pack.items) as never);
    }
    const [t] = await sql`update hill_trips set ${sql(f as never)} where id = ${b.id} and user_id = ${u.id} returning event_id, start_name, start_lat, start_lon`;
    if (t.event_id) {
      const end = time ? endTime(time, route ? tripMinutes(route) : null) : null;
      const moved = "start_name" in b || "route_id" in b ? { place: tripStart(t as never, route)?.name || null } : {};
      await sql`update events set ${sql({ day, start_time: time, end_time: end, ...moved } as never)} where id = ${t.event_id} and user_id = ${u.id}`;
    }
    return Response.json(await loadHills(u.id));
  }
  return bad("Unknown type.");
}

const TABLES: Record<string, string> = { peak: "hill_peaks", route: "hill_routes", climb: "hill_climbs", trip: "hill_trips", gear: "hill_gear" };
/** ?type=peak|route|climb|trip|gear&id=… A planned trip takes its calendar event with it while it's still ahead. */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  const table = TABLES[q.get("type") ?? ""];
  if (!UUID_RE.test(id) || !table) return bad("Unknown item.");
  const sql = await db();
  if (table === "hill_trips")
    await sql`delete from events where user_id = ${u.id} and day >= ${today()} and id = (select event_id from hill_trips where id = ${id} and user_id = ${u.id})`;
  await sql`delete from ${sql(table)} where id = ${id} and user_id = ${u.id}`;
  return Response.json(await loadHills(u.id));
}
