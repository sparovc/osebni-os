/**
 * Hills: summits climbed (how often, when), summits to climb, the routes up, planned trips and gear.
 * Pure helpers (no database, no network), so they can be tested.
 */

export const DIFFS = ["easy", "demanding", "very"] as const;
export type Diff = (typeof DIFFS)[number];
/** The three grades of Slovenian trails: lahka, zahtevna, zelo zahtevna. */
export const DIFF_LABEL: Record<Diff, string> = {
  easy: "Easy",
  demanding: "Demanding",
  very: "Very demanding",
};

export const KINDS = ["marked", "unmarked", "ferrata", "road", "ski", "winter"] as const;
/** What the way up is, apart from how hard it is. It changes what goes on the packing list. */
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  marked: "Marked path",
  unmarked: "Unmarked path",
  ferrata: "Via ferrata",
  road: "Forest road",
  ski: "Ski tour",
  winter: "Winter climb",
};
export const isKind = (v: unknown): v is Kind => KINDS.includes(v as Kind);

export type Prec = "day" | "month" | "year";
export type Track = [number, number][];

export type Route = {
  id: string;
  peak_id: string;
  name: string;
  start_name: string | null;
  start_ele: number | null;
  start_lat: number | null;
  start_lon: number | null;
  /** There and back. */
  km: number | null;
  /** Measured on the map by the site, not given by a source. */
  km_est: boolean;
  up: number | null;
  /** Walking time to the top, as on signposts. */
  minutes: number | null;
  difficulty: Diff | null;
  kind: Kind | null;
  gear: string | null;
  link: string | null;
  note: string | null;
  track: Track | null;
};
export type Climb = {
  id: string;
  peak_id: string;
  route_id: string | null;
  day: string;
  prec: Prec;
  km: number | null;
  up: number | null;
  /** The whole trip. */
  minutes: number | null;
  with_who: string | null;
  note: string | null;
};
export type Peak = {
  id: string;
  name: string;
  ele: number | null;
  lat: number | null;
  lon: number | null;
  wish: boolean;
  /** Climbs from before the log, without a date. */
  before: number;
  note: string | null;
  /** The summit's number on hribi.net, for their forecast and list of routes: the user's own, or a known one. */
  hribi: number | null;
  created_at: string;
  routes: Route[];
  climbs: Climb[];
};
export type PackItem = { text: string; why: string; group: PackGroup; have: boolean | null; done: boolean; ai: boolean };
export type Trip = {
  id: string;
  peak_id: string;
  route_id: string | null;
  day: string;
  start_time: string | null;
  /** Where this trip starts and what kind of path it takes, when picked apart from the route. */
  start_name: string | null;
  start_lat: number | null;
  start_lon: number | null;
  kind: Kind | null;
  pack: PackItem[];
  tip: string | null;
  event_id: string | null;
};
export type Gear = { id: string; name: string; own: boolean };

// ---- words and numbers ----------------------------------------------------------

export const fold = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();

/** 95 → "1 h 35 min". */
export function mins(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "";
  const m = Math.round(n);
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}
export const km1 = (n: number) => `${n.toLocaleString("en-GB", { maximumFractionDigits: 1 })} km`;
export const metres = (n: number) => `${Math.round(n).toLocaleString("en-GB")} m`;

/** "3 h 50 min", "3h50", "2 uri 30 minut", "2:30", "45 min", "1,5 h" → minutes. */
export function parseMinutes(t: string): number | null {
  const s = fold(t).replace(/,/g, ".");
  let m = s.match(/^(\d{1,2}):([0-5]\d)$/);
  if (m) return +m[1] * 60 + +m[2];
  m = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hours?|hrs?|ur[aei]?|std|ore|ora|sat[ai]?)\b\s*(?:(?:in|and)\s*)?(?:(\d{1,2})\s*(?:min\w*|')?)?/) ?? s.match(/(\d+)h(\d{2})/);
  if (m) {
    const v = Math.round(+m[1] * 60) + (m[2] ? +m[2] : 0);
    return v > 0 && v <= 48 * 60 ? v : null;
  }
  m = s.match(/(\d{1,4})\s*(?:min\w*|')/);
  if (m) return +m[1] > 0 ? +m[1] : null;
  return null;
}

/** The grade a source's words mean, in Slovenian, English, Croatian, Italian or German. */
export function parseDiff(t: string): Diff | null {
  const s = fold(t);
  if (!s) return null;
  if (/zelo zahtevn|very (difficult|demanding)|vrlo zahtj|vrlo tesk|molto (difficile|impegnativ)|sehr schwierig|ferrat|alpinist/.test(s)) return "very";
  if (/\b(delno zahtevn|partly|zahtevn|zahtjevn|difficult|demanding|tesk|difficile|impegnativ|schwierig|moderate|srednj)/.test(s)) return "demanding";
  if (/lahk|easy|lagan|lak[aeo]\b|facile|leicht/.test(s)) return "easy";
  return null;
}

/** The kind of path a source's words mean ("zahtevno brezpotje" → unmarked), or null when they don't say. */
export function parseKind(t: string): Kind | null {
  const s = fold(t);
  if (/turno ?smuc|turni smuk|smucars|ski ?tour|scialpin/.test(s)) return "ski";
  if (/ferat|ferrat|klettersteig|zavarovana (plezalna )?pot/.test(s)) return "ferrata";
  if (/zimski (vzpon|pristop)|grapa|winter (climb|ascent)/.test(s)) return "winter";
  if (/neoznac|brezpot|unmarked|pathless|bespuc|neobiljez|off.?trail|non segnat|unmarkiert|weglos|alpinist/.test(s)) return "unmarked";
  if (/(gozdn|makadamsk)\w* cest|forest road|forststra/.test(s)) return "road";
  if (/oznacen|markiran|marked|obiljezen|segnat|markiert/.test(s)) return "marked";
  return null;
}

// ---- where it starts ------------------------------------------------------------------

export type StartAt = { name: string; lat: number | null; lon: number | null };
/** The trip's own start and kind of path, or its route's. */
export function tripStart(t: Pick<Trip, "start_name" | "start_lat" | "start_lon">, r: Route | null): StartAt | null {
  if (t.start_name || t.start_lat != null) return { name: t.start_name ?? "", lat: t.start_lat, lon: t.start_lon };
  return r && (r.start_name || r.start_lat != null) ? { name: r.start_name ?? "", lat: r.start_lat, lon: r.start_lon } : null;
}
const query = (s: StartAt) => encodeURIComponent(s.lat != null && s.lon != null ? `${s.lat},${s.lon}` : s.name);
/** The place on Google Maps, and the way there from where the phone is. */
export const mapsPlace = (s: StartAt) => `https://www.google.com/maps/search/?api=1&query=${query(s)}`;
export const mapsDrive = (s: StartAt) => `https://www.google.com/maps/dir/?api=1&destination=${query(s)}`;

/** "46.3131, 14.4187" typed by hand (or copied from a map) → a position. */
export function parsePosition(t: string): [number, number] | null {
  const m = t.trim().match(/^(-?\d{1,2}[.,]\d{2,})\s*°?\s*N?[\s,;/]+(-?\d{1,3}[.,]\d{2,})\s*°?\s*E?$/i);
  if (!m) return null;
  const at: [number, number] = [+m[1].replace(",", "."), +m[2].replace(",", ".")];
  return Math.abs(at[0]) <= 90 && Math.abs(at[1]) <= 180 ? at : null;
}

const WINDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** Which side of `from` the point lies on. */
export function sideOf(from: [number, number], to: [number, number]): string {
  const east = (to[1] - from[1]) * Math.cos((from[0] * Math.PI) / 180);
  const a = (Math.atan2(east, to[0] - from[0]) * 180) / Math.PI;
  return WINDS[Math.round(((a + 360) % 360) / 45) % 8];
}

// ---- how long, and when to start -----------------------------------------------------

/**
 * The whole trip in minutes. With the time up known: up, and down in 70 % of it. Without: the German/Alpine
 * Club rule (4 km/h along, 300 m/h up, 500 m/h down; the longer part plus half the shorter).
 */
export function tripMinutes(r: Pick<Route, "km" | "up" | "minutes">): number | null {
  if (r.minutes) return Math.round(r.minutes * 1.7);
  if (r.km == null && r.up == null) return null;
  const along = ((r.km ?? 0) / 4) * 60;
  const steep = (((r.up ?? 0) / 300 + (r.up ?? 0) / 500) * 60);
  const t = Math.max(along, steep) + Math.min(along, steep) / 2;
  return t > 0 ? Math.round(t) : null;
}

/** Sunrise and sunset in Slovenia's time, to a minute or two (NOAA's equations). */
export function sunTimes(day: string, lat: number, lon: number): { sunrise: string; sunset: string } | null {
  const rad = Math.PI / 180;
  const noon = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(noon)) return null;
  const n = noon / 864e5 + 2440587.5 - 2451545 - lon / 360;
  const M = (357.5291 + 0.98560028 * n) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 282.9372) % 360;
  const transit = 2451545 + n + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.44 * rad));
  const cos = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (Math.abs(cos) > 1) return null;
  const half = Math.acos(cos) / rad / 360;
  const at = (jd: number) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date((jd - 2440587.5) * 864e5));
  return { sunrise: at(transit - half), sunset: at(transit + half) };
}

const toMin = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** The latest start that is back an hour before sunset, with 15 % on top for breaks; null when the day is too short. */
export function startBy(sunset: string | null, total: number | null): string | null {
  if (!sunset || !total) return null;
  const t = toMin(sunset) - 60 - total * 1.15;
  return t >= 4 * 60 ? toTime(Math.floor(t / 15) * 15) : null;
}

/** When a trip that starts at `start` ends (breaks included), or null past midnight. */
export function endTime(start: string, total: number | null): string | null {
  const m = Math.ceil((toMin(start) + (total ?? 300) * 1.15) / 15) * 15;
  return m < 24 * 60 ? toTime(m) : null;
}

// ---- the log ------------------------------------------------------------------------

export const climbCount = (p: Pick<Peak, "before" | "climbs">) => p.before + p.climbs.length;
/** What one climb added up to: its own numbers, or its route's. */
export function climbNumbers(c: Climb, routes: Route[]) {
  const r = routes.find((x) => x.id === c.route_id);
  return { km: c.km ?? r?.km ?? null, up: c.up ?? r?.up ?? null, minutes: c.minutes ?? null };
}

export function hillStats(peaks: Peak[], year: number) {
  const done = peaks.filter((p) => climbCount(p) > 0);
  const y = String(year);
  let climbs = 0, thisYear = 0, up = 0, upYear = 0, km = 0;
  const newThisYear = new Set<string>();
  for (const p of done) {
    climbs += climbCount(p);
    for (const c of p.climbs) {
      const n = climbNumbers(c, p.routes);
      up += n.up ?? 0;
      km += n.km ?? 0;
      if (c.day.startsWith(y)) {
        thisYear++;
        upYear += n.up ?? 0;
      }
    }
    if (!p.before && p.climbs.length && p.climbs.every((c) => c.day.startsWith(y))) newThisYear.add(p.id);
  }
  const top = done.filter((p) => p.ele != null).sort((a, b) => b.ele! - a.ele!)[0] ?? null;
  const most = [...done].sort((a, b) => climbCount(b) - climbCount(a))[0] ?? null;
  return {
    summits: done.length,
    climbs,
    thisYear,
    newThisYear: newThisYear.size,
    up,
    upYear,
    km: Math.round(km * 10) / 10,
    highest: top ? { name: top.name, ele: top.ele! } : null,
    most: most && climbCount(most) > 1 ? { name: most.name, n: climbCount(most) } : null,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12 Jul 2024", "Jul 2024" or "2024", as precisely as the climb's date is known. */
export function climbDate(c: Pick<Climb, "day" | "prec">): string {
  const [y, m, d] = c.day.split("-").map(Number);
  return c.prec === "year" ? String(y) : c.prec === "month" ? `${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]} ${y}`;
}

const real = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** "12. 7. 2024", "2024-07-12", "7/2024", "2024" → a date and how exact it is. Not after `today`. */
export function parseWhen(t: string, today: string): { day: string; prec: Prec } | null {
  const s = t.trim();
  let out: { day: string; prec: Prec } | null = null;
  let m = s.match(/^(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./]\s*(\d{4})$/);
  if (m && real(+m[3], +m[2], +m[1])) out = { day: iso(+m[3], +m[2], +m[1]), prec: "day" };
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m && real(+m[1], +m[2], +m[3])) out = { day: s, prec: "day" };
  m = s.match(/^(\d{1,2})\s*[./]\s*(\d{4})$/);
  if (m && +m[1] >= 1 && +m[1] <= 12) out = { day: iso(+m[2], +m[1], 1), prec: "month" };
  m = s.match(/^((?:19|20)\d{2})$/);
  if (m) out = { day: iso(+m[1], 1, 1), prec: "year" };
  return out && out.day <= today && out.day >= "1930-01-01" ? out : null;
}

export type PastedPeak = { name: string; ele: number | null; before: number; climbs: { day: string; prec: Prec }[] };
/**
 * Summits from pasted lines: "Storžič; 12.7.2024, 2022; 3x". Only the name is required. "3x" is how often in
 * all: climbs without a date fill up to it. "Stol (2236 m)" gives the height.
 */
export function parsePeakList(text: string, today: string): { peaks: PastedPeak[]; bad: string[] } {
  const peaks: PastedPeak[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•·]|\d{1,3}[.)]\s)\s*/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s*[;|\t]\s*/);
    let name = parts[0];
    let ele: number | null = null;
    let total: number | null = null;
    const e = name.match(/[\s,(]+(\d[\d. ]{1,5}\d)\s*(?:m|mnv|m n\. ?v\.)\)?\s*$/i);
    if (e) {
      ele = +e[1].replace(/[. ]/g, "");
      name = name.slice(0, e.index).trim();
    }
    const count = name.match(/\s+(?:x\s*(\d{1,3})|(\d{1,3})\s*x)$/i);
    if (count) {
      total = +(count[1] ?? count[2]);
      name = name.slice(0, count.index).trim();
    }
    const climbs: PastedPeak["climbs"] = [];
    let ok = name.length >= 2 && name.length <= 80 && /\p{L}/u.test(name);
    for (const f of parts.slice(1).flatMap((p) => p.split(/\s*,\s*/))) {
      if (!f) continue;
      const n = f.match(/^(?:x\s*(\d{1,3})|(\d{1,3})\s*(?:x|krat|times?))$/i);
      const h = f.match(/^(\d[\d. ]{1,5}\d)\s*(?:m|mnv)$/i);
      const w = parseWhen(f, today);
      if (n) total = +(n[1] ?? n[2]);
      else if (h) ele = +h[1].replace(/[. ]/g, "");
      else if (w) climbs.push(w);
      else ok = false;
    }
    if (ele != null && (ele < 1 || ele > 8849)) ele = null;
    if (!ok) bad.push(line.slice(0, 80));
    else peaks.push({ name, ele, before: Math.max(0, Math.min(999, total ?? (climbs.length ? 0 : 1)) - climbs.length), climbs });
  }
  return { peaks: peaks.slice(0, 200), bad: bad.slice(0, 20) };
}

// ---- reading a route from a page or a post ------------------------------------------------

export type RouteRead = {
  peak: string | null;
  peak_ele: number | null;
  name: string | null;
  start_name: string | null;
  start_ele: number | null;
  start_lat: number | null;
  start_lon: number | null;
  km: number | null;
  up: number | null;
  minutes: number | null;
  difficulty: Diff | null;
  kind: Kind | null;
  gear: string | null;
};
export const EMPTY_READ: RouteRead = {
  peak: null, peak_ele: null, name: null, start_name: null, start_ele: null, start_lat: null, start_lon: null,
  km: null, up: null, minutes: null, difficulty: null, kind: null, gear: null,
};

const FIELD: [keyof typeof FIELDS, RegExp][] = [];
const FIELDS = {
  start: "Izhodišče|Starting point|Start|Polazište|Polazna točka|Punto di partenza|Ausgangspunkt",
  coords: "Širina/Dolžina|Lat/Lon|Latitude/Longitude|Širina/Dužina|Latitudine/Longitudine|Breite/Länge|Koordinate",
  goal: "Cilj|Destination|Goal|Destinazione|Ziel",
  path: "Ime poti|Name of path|Ime puta|Nome del sentiero|Name des Weges",
  time: "Čas hoje|Čas vzpona|Walking time|Time of walking|Vrijeme hodanja|Tempo di cammino|Gehzeit",
  diff: "Zahtevnost|Difficulty|Zahtjevnost|Težina|Difficoltà|Schwierigkeit",
  gainPath: "Višinska razlika po poti|Elevation difference along the route|Altitude difference (?:po putu|along the route|along the path)|Visinska razlika po putu|Dislivello lungo il percorso|Höhenunterschied auf dem Weg",
  gain: "Višinska razlika|Vzpon|Elevation gain|Altitude difference|Visinska razlika|Dislivello|Höhenunterschied",
  length: "Dolžina(?: poti| ture)?|Razdalja|Length|Distance|Duljina|Lunghezza|Länge",
  map: "Zemljevid|Map|Zemljovid|Karta|Mappa|Karte",
  summer: "Priporočena oprema \\(poletje\\)|Recommended equipment \\(summer\\)|Preporučena oprema \\(ljeto\\)|Attrezzatura consigliata \\(estate\\)|Empfohlene Ausrüstung \\(Sommer\\)|Oprema",
  winter: "Priporočena oprema \\(zima\\)|Recommended equipment \\(winter\\)|Preporučena oprema \\(zima\\)|Attrezzatura consigliata \\(inverno\\)|Empfohlene Ausrüstung \\(Winter\\)",
  end: "Ogledov|Število ogledov|Views|Pregleda|Visite|Ansichten|Število slik|Number of pictures",
};
for (const [k, v] of Object.entries(FIELDS)) FIELD.push([k as keyof typeof FIELDS, new RegExp(`(?:^|[\\n>•·*]|\\s)(${v})\\s*:`, "giu")]);

/** A page's text with line breaks where blocks end. */
export function plainText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h\d|\/table)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&deg;/g, "°")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([SsCcZz])caron;/g, (_, c) => `${c}\u030c`.normalize("NFC"))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n[ \n]*/g, "\n")
    .trim();
}

const placeEle = (t: string) => {
  const m = t.match(/^(.*?)\s*\((\d[\d.\s]*)\s*m\)?/);
  const name = (m ? m[1] : t).replace(/\s+/g, " ").trim().slice(0, 80);
  const ele = m ? +m[2].replace(/[.\s]/g, "") : null;
  return { name: name || null, ele: ele != null && ele < 9000 ? ele : null };
};

/**
 * The facts of a route from labelled text: hribi.net pages (and its sister sites in other languages), or a
 * post with "Izhodišče: …", "Čas hoje: …" lines. Only facts are read, never the description.
 */
export function readRouteText(text: string): RouteRead {
  const hits: { k: keyof typeof FIELDS; at: number; end: number }[] = [];
  for (const [k, re] of FIELD) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) hits.push({ k, at: m.index, end: m.index + m[0].length });
  }
  // "Višinska razlika po poti:" also starts like "Višinska razlika": the regexes ask for the colon, so they don't clash.
  hits.sort((a, b) => a.at - b.at);
  const val: Partial<Record<keyof typeof FIELDS, string>> = {};
  hits.forEach((h, i) => {
    const stop = hits[i + 1]?.at ?? h.end + 160;
    // Up to the line's end; a value may also start on the next line.
    const v = text.slice(h.end, Math.min(stop, h.end + 160)).trim().split("\n")[0].trim();
    if (v) val[h.k] = v;
  });
  const out: RouteRead = { ...EMPTY_READ };
  if (val.goal) {
    const p = placeEle(val.goal);
    out.peak = p.name;
    out.peak_ele = p.ele;
  }
  if (val.start) {
    const p = placeEle(val.start);
    out.start_name = p.name;
    out.start_ele = p.ele;
  }
  const c = (val.coords ?? "").match(/(\d{2}[.,]\d{3,7})\s*°?\s*N?[\s,;/]+(\d{1,2}[.,]\d{3,7})/i);
  if (c) {
    const lat = +c[1].replace(",", "."), lon = +c[2].replace(",", ".");
    if (lat > 40 && lat < 52 && lon > 5 && lon < 20) {
      out.start_lat = lat;
      out.start_lon = lon;
    }
  }
  out.name = val.path?.slice(0, 120) ?? null;
  out.minutes = val.time ? parseMinutes(val.time) : null;
  out.difficulty = val.diff ? parseDiff(val.diff) : null;
  out.kind = val.diff ? parseKind(val.diff) : null;
  const metresIn = (t?: string) => {
    const m = t?.match(/(\d[\d.\s]*)\s*m\b/);
    const n = m ? +m[1].replace(/[.\s]/g, "") : NaN;
    return n > 0 && n < 6000 ? n : null;
  };
  out.up = metresIn(val.gainPath) ?? metresIn(val.gain);
  const len = val.length?.replace(",", ".").match(/(\d{1,3}(?:\.\d+)?)\s*km/i);
  out.km = len ? +len[1] : null;
  const summer = val.summer?.trim(), winter = val.winter?.trim();
  out.gear = [summer ? `Summer: ${summer}` : "", winter ? `Winter: ${winter}` : ""].filter(Boolean).join(" · ").slice(0, 300) || null;
  return out;
}
export const readSomething = (r: RouteRead) => !!(r.peak || r.start_name || r.minutes || r.up || r.km);

// ---- GPX ----------------------------------------------------------------------------

const R = 6371;
export function dist(a: [number, number], b: [number, number]) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** At most `max` points, first and last kept: enough to draw the line. */
export function thin<T>(pts: T[], max: number): T[] {
  if (pts.length <= max) return pts;
  const step = (pts.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => pts[Math.round(i * step)]);
}

/** A recorded or planned track: length, climb, time, day, its highest point and a thinned line. */
export function parseGpx(xml: string, tz = "Europe/Ljubljana") {
  const pts: { at: [number, number]; ele: number | null; t: number | null }[] = [];
  for (const m of xml.matchAll(/<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g)) {
    const lat = Number(m[2].match(/\blat=["']([-\d.]+)/)?.[1]);
    const lon = Number(m[2].match(/\blon=["']([-\d.]+)/)?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const ele = m[3]?.match(/<ele>\s*([-\d.]+)/)?.[1];
    const t = m[3]?.match(/<time>\s*([^<\s]+)/)?.[1];
    const ms = t ? Date.parse(t) : NaN;
    pts.push({ at: [lat, lon], ele: ele != null && Number.isFinite(+ele) ? +ele : null, t: Number.isFinite(ms) ? ms : null });
  }
  if (pts.length < 2) return null;
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += dist(pts[i - 1].at, pts[i].at);
  // GPS heights jitter: smooth close points over 5 of them, and count a climb only once it's 5 m above the last low.
  const half = (km * 1000) / pts.length < 40 ? 2 : 0;
  const eles = pts.map((p) => p.ele).filter((e): e is number => e != null);
  let up: number | null = null;
  if (eles.length > pts.length / 2) {
    const s = eles.map((_, i) => {
      const w = eles.slice(Math.max(0, i - half), i + half + 1);
      return w.reduce((a, b) => a + b, 0) / w.length;
    });
    let low = s[0], gain = 0;
    for (const e of s) {
      if (e < low) low = e;
      else if (e - low >= 5) {
        gain += e - low;
        low = e;
      }
    }
    up = Math.round(gain);
  }
  const top = pts.reduce((a, b) => ((b.ele ?? -1e4) > (a.ele ?? -1e4) ? b : a));
  const times = pts.map((p) => p.t).filter((t): t is number => t != null);
  const minutes = times.length > 1 ? Math.round((times.at(-1)! - times[0]) / 60000) : null;
  return {
    km: Math.round(km * 10) / 10,
    up,
    minutes: minutes && minutes > 0 && minutes < 48 * 60 ? minutes : null,
    day: times.length ? new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(times[0])) : null,
    top: top.ele != null ? { lat: top.at[0], lon: top.at[1], ele: Math.round(top.ele) } : null,
    start: pts[0].at,
    track: thin(pts.map((p) => [+p.at[0].toFixed(5), +p.at[1].toFixed(5)] as [number, number]), 300),
  };
}

/** A track from the browser, checked before it's stored. */
export function cleanTrack(v: unknown): Track | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const out: Track = [];
  for (const p of v.slice(0, 2000)) {
    if (!Array.isArray(p)) return null;
    const lat = Number(p[0]), lon = Number(p[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    out.push([+lat.toFixed(5), +lon.toFixed(5)]);
  }
  return thin(out, 300);
}

// ---- the day's weather at the top -----------------------------------------------------------

export type SummitDay = {
  date: string;
  src: "ARSO" | "Open-Meteo";
  tMin: number | null;
  tMax: number | null;
  feels: number | null;
  wind: number | null;
  gusts: number | null;
  rain: number | null;
  snow: number | null;
  chance: number | null;
  icon: string;
  text: string;
  freezing: number | null;
  sunrise: string | null;
  sunset: string | null;
};
export type Verdict = { level: "good" | "ok" | "poor"; why: string[] };

/** How the weather looks for the top between 7 and 17: only the weather, not the snow, the path or avalanches. */
export function verdict(d: Omit<SummitDay, "date" | "src" | "sunrise" | "sunset">): Verdict {
  const poor: string[] = [];
  const ok: string[] = [];
  const t = d.text.toLowerCase();
  const wet = Math.max(d.rain ?? 0, d.snow ?? 0);
  const white = (d.snow ?? 0) > 0 || /snow|sleet/.test(t);
  if (/thunder/.test(t)) poor.push("thunderstorms");
  if (wet >= 3 || /heavy (rain|snow)/.test(t)) poor.push(white ? "snowfall" : "rain");
  else if (wet >= 0.5 || /rain|snow|shower|sleet|drizzle/.test(t)) ok.push(white ? "a little snow" : "some rain");
  else if ((d.chance ?? 0) >= 50) ok.push(`${d.chance} % chance of rain`);
  const wind = d.wind ?? 0;
  if (wind >= 60) poor.push(`wind ${wind} km/h`);
  else if (wind >= 40) ok.push(`wind ${wind} km/h`);
  else if ((d.gusts ?? 0) >= 70) ok.push(`gusts ${d.gusts} km/h`);
  const cold = d.feels ?? d.tMin;
  if (cold != null && cold <= -20) poor.push(`feels like ${cold}°`);
  else if (cold != null && cold <= -10) ok.push(`feels like ${cold}°`);
  if (d.tMax != null && d.tMax >= 30) ok.push("hot");
  if (/fog/.test(t)) ok.push("fog");
  else if (/^(overcast|cloudy|mostly cloudy)/.test(t) && !poor.length) ok.push("clouds");
  return poor.length ? { level: "poor", why: [...poor, ...ok].slice(0, 3) } : ok.length ? { level: "ok", why: ok.slice(0, 3) } : { level: "good", why: [] };
}

const RANK = { good: 0, ok: 1, poor: 2 } as const;
/** The best day ahead: the weather first, then a day at the weekend, then the sooner one. Null when all are poor. */
export function bestDay<T extends { date: string; v: Verdict }>(days: T[]): T | null {
  const weekend = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
  const sorted = days
    .filter((d) => d.v.level !== "poor")
    .sort((a, b) => RANK[a.v.level] - RANK[b.v.level] || Number(weekend(b.date)) - Number(weekend(a.date)) || a.date.localeCompare(b.date));
  return sorted[0] ?? null;
}

// ---- gear and what to pack ---------------------------------------------------------------------

export const PACK_GROUPS = ["wear", "safety", "technical", "food", "other"] as const;
export type PackGroup = (typeof PACK_GROUPS)[number];
export const PACK_LABEL: Record<PackGroup, string> = {
  wear: "Wear and layers",
  safety: "Always with you",
  technical: "Technical",
  food: "Food and water",
  other: "Also useful",
};

/** Kinds of gear and the words for them, English and Slovenian (without diacritics). */
const GEAR: Record<string, { name: string; re: RegExp }> = {
  boots: { name: "Hiking boots", re: /\b(boots?|gojzarji|gojzerji|pohodn\w* (cevlj|obut)\w*|pohodni copati|trail shoes|approach shoes)\b/ },
  pack: { name: "Backpack", re: /\b(backpack|rucksack|nahrbtnik|daypack)\b/ },
  shell: { name: "Waterproof jacket", re: /\b(waterproof|rain ?jacket|hardshell|shell|vetrovka|dezn\w* (jakna|bunda)|anorak|pelerina|poncho|gore.?tex)\b/ },
  warm: { name: "Warm layer (fleece or down)", re: /\b(fleece|flis|down jacket|puhovka|puffer|warm layer|midlayer|primaloft)\b/ },
  base: { name: "Thermal base layer", re: /\b(thermal|base ?layer|merino|termo\w*|aktivno perilo)\b/ },
  spare: { name: "Dry spare shirt", re: /\b(spare shirt|rezervna majica|spare t-?shirt)\b/ },
  hat: { name: "Warm hat", re: /\b(beanie|warm hat|kapa)\b/ },
  gloves: { name: "Gloves", re: /\b(gloves|rokavice)\b/ },
  cap: { name: "Sun cap", re: /\b(cap|sun hat|silterica|kapa s senco|klobuk)\b/ },
  sun: { name: "Sunscreen", re: /\b(sunscreen|sun ?cream|krema za soncenje|soncna krema)\b/ },
  glasses: { name: "Sunglasses", re: /\b(sunglasses|ocala)\b/ },
  lamp: { name: "Headlamp", re: /\b(head ?lamp|head ?torch|celna svetilka|naglavna svetilka|celka)\b/ },
  aid: { name: "First-aid kit", re: /\b(first.?aid|prva pomoc)\b/ },
  foil: { name: "Emergency blanket", re: /\b(emergency blanket|space blanket|astrofolija|astro folija|bivak vreca|bivy)\b/ },
  map: { name: "Map or offline map", re: /\b(map|zemljevid|karta|offline map)\b/ },
  power: { name: "Charged phone and power bank", re: /\b(power ?bank|phone|telefon|polnilna baterija|prenosna baterija)\b/ },
  poles: { name: "Trekking poles", re: /\b(poles|palice|pohodne palice)\b/ },
  skis: { name: "Touring skis and skins", re: /\b(touring skis?|ski touring|skins|turn\w* smuci)\b/ },
  helmet: { name: "Helmet", re: /\b(helmet|celada)\b/ },
  ferrata: { name: "Harness and via ferrata set", re: /\b(ferrata\w*|samovarovaln\w*|harness|plezalni pas)\b/ },
  crampons: { name: "Crampons", re: /\b(crampons?|dereze)\b/ },
  axe: { name: "Ice axe", re: /\b(ice ?axe|cepin)\b/ },
  spikes: { name: "Microspikes", re: /\b(micro ?spikes|mikrospajki|verige za cevlje|male dereze|spikes)\b/ },
  gaiters: { name: "Gaiters", re: /\b(gaiters|gamase)\b/ },
  avalanche: { name: "Avalanche beacon, shovel and probe", re: /\b(beacon|transceiver|lavinsk\w*|plazovna zolna|zolna|sonda|shovel|probe)\b/ },
  bottle: { name: "Water bottle", re: /\b(bottle|flask|steklenica|bidon|camel\w*|meh)\b/ },
  thermos: { name: "Thermos with something hot", re: /\b(thermos|termovka|termos)\b/ },
};
export type GearKey = keyof typeof GEAR;
/** Which kind of gear a name is ("Dereze Petzl" → crampons), or null. */
export const gearKind = (name: string): string | null => Object.entries(GEAR).find(([, g]) => g.re.test(fold(name)))?.[0] ?? null;
/** A starter list to tick through: what's owned and what's missing. */
export const GEAR_STARTER = ["boots", "pack", "shell", "warm", "base", "hat", "gloves", "cap", "glasses", "lamp", "aid", "foil", "power", "poles", "bottle", "thermos", "helmet", "ferrata", "gaiters", "spikes", "crampons", "axe", "avalanche"].map((k) => GEAR[k].name);

export type PackInput = {
  ele: number | null;
  day: string;
  difficulty: Diff | null;
  kind: Kind | null;
  total: number | null; // the whole trip, minutes
  weather: Pick<SummitDay, "tMin" | "tMax" | "feels" | "wind" | "rain" | "snow" | "text"> | null;
  snowCm: number | null; // measured at a station at a similar height
  gear: Gear[];
};

/**
 * What to pack, by rule: the things that go along every time, and what this trip's height, season, snow, grade
 * and weather add. `have` says whether it's in the user's gear (null: nothing is ticked as owned yet).
 */
export function packList(p: PackInput): PackItem[] {
  const month = +p.day.slice(5, 7);
  const ele = p.ele ?? 0;
  const w = p.weather;
  const cold = w?.feels ?? w?.tMin ?? null;
  const coldSeason = month >= 11 || month <= 4;
  const snowy = (p.snowCm ?? 0) >= 10;
  const winter = snowy || (coldSeason && ele >= 1500);
  const hours = p.total ? p.total / 60 : null;
  const out: { key: string | null; text: string; why: string; group: PackGroup }[] = [];
  const add = (key: string, why: string, group: PackGroup, text = GEAR[key].name) => out.push({ key, text, why, group });
  const own = new Map<string, boolean>();
  for (const g of p.gear) {
    const k = gearKind(g.name);
    if (k) own.set(k, own.get(k) || g.own);
  }

  if (p.kind === "ski") add("boots", "boots that fit the bindings", "wear", "Ski touring boots");
  else add("boots", "grip and ankle support", "wear");
  if (cold != null && cold <= 0) add("base", `feels like ${cold}° at the top`, "wear");
  add("warm", cold != null ? `feels like ${cold}° at the top` : "it's colder at the top", "wear");
  add("shell", (w?.rain ?? 0) >= 0.5 || /rain|shower|snow/i.test(w?.text ?? "") ? "rain or snow in the forecast" : (w?.wind ?? 0) >= 30 ? `wind ${w!.wind} km/h` : "weather turns fast", "wear");
  if ((cold != null && cold <= 8) || coldSeason) {
    add("hat", "wind and cold at the top", "wear");
    add("gloves", winter ? "take a spare pair in winter" : "cold hands on rock and cables", "wear");
  }
  add("spare", "for the top, after sweating", "wear");
  if ((w?.tMax ?? 0) >= 15 || (month >= 5 && month <= 9)) {
    add("cap", "sun", "wear");
    add("sun", "UV is stronger higher up", "safety");
  }
  if (snowy || winter || (month >= 5 && month <= 9)) add("glasses", winter ? "sun on snow" : "sun", "wear");

  add("lamp", hours != null && hours > 6 ? `the trip takes about ${Math.round(hours)} h` : "in case it takes longer", "safety");
  add("aid", "blisters, cuts, painkillers", "safety");
  add("foil", "if you have to wait for help", "safety");
  add("map", p.kind === "unmarked" ? "no waymarks on this path" : "no signal in many valleys", "safety");
  add("power", "112 for mountain rescue; cold drains batteries", "safety");

  const ski = p.kind === "ski", ice = p.kind === "winter";
  if (ski) add("skis", "for the way up and down", "technical");
  if (p.kind === "ferrata" || p.difficulty === "very") {
    add("helmet", "loose rock", "technical");
    if (!ski) add("ferrata", p.kind === "ferrata" ? "a path with cables" : "very demanding path with cables", "technical");
  } else if (ski || ice) add("helmet", ski ? "for the way down" : "falling ice and rock", "technical");
  else if (p.difficulty === "demanding" && p.kind !== "road") add("helmet", "loose rock on demanding paths", "technical");
  if (ski || ice || (winter && ele >= 1500 && p.kind !== "road")) {
    const why = snowy ? `about ${p.snowCm} cm of snow at a similar height` : ski || ice ? "for hard snow and ice" : "winter conditions are likely at this height";
    add("crampons", why, "technical");
    add("axe", why, "technical");
    add("avalanche", "for avalanche terrain; check the bulletin first", "technical");
  } else if (winter || (coldSeason && ele >= 700)) add("spikes", p.kind === "road" ? "icy road" : "icy paths", "technical");
  if (snowy) add("gaiters", `about ${p.snowCm} cm of snow at a similar height`, "technical");
  if (ski) add("poles", "for the climb", "other");
  else if ((hours ?? 0) >= 4 || winter) add("poles", "easier on the knees on the way down", "other");

  const litres = Math.max(1, Math.min(4, Math.round((hours ?? 4) * ((w?.tMax ?? 10) >= 20 ? 0.6 : 0.4) * 2) / 2));
  add("bottle", hours ? `for about ${Math.round(hours)} h` : "count half a litre an hour", "food", `Water, ${litres} l`);
  out.push({ key: null, text: "Food for the way and a reserve", why: hours ? `for about ${Math.round(hours)} h` : "something every hour", group: "food" });
  if ((cold ?? 10) <= 0) add("thermos", `feels like ${cold}° at the top`, "food");
  out.push({ key: null, text: "ID, PZS card and some cash", why: "huts don't always take cards", group: "other" });

  return out.map(({ key, text, why, group }) => ({
    text,
    why,
    group,
    have: !key || key === "spare" || key === "map" || !p.gear.some((g) => g.own) ? null : (own.get(key) ?? false),
    done: false,
    ai: false,
  }));
}

/** Keeps the AI's additions usable: short, new, nothing the user avoids eating, at most six. */
export function cleanExtras(raw: unknown, have: string[], avoid: string): { items: PackItem[]; tip: string | null } {
  const o = (raw && typeof raw === "object" ? raw : {}) as { extras?: unknown; tip?: unknown };
  const words = (t: string) => new Set(fold(t).split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !/^(and|for|with|the|extra|spare)$/.test(x)));
  const taken = have.map(words);
  const no = avoid.split(/[,;\n]+/).map((x) => fold(x).replace(/(es|s)$/, "")).filter((x) => x.length > 2);
  const bad = (t: string) => no.some((n) => fold(t).includes(n));
  const items: PackItem[] = [];
  for (const e of Array.isArray(o.extras) ? o.extras : []) {
    const x = (e && typeof e === "object" ? e : {}) as { item?: unknown; why?: unknown; group?: unknown };
    const text = typeof x.item === "string" ? x.item.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    const why = typeof x.why === "string" ? x.why.replace(/\s+/g, " ").trim().slice(0, 100) : "";
    if (text.length < 3 || bad(text) || bad(why)) continue;
    const ws = words(text);
    if (ws.size && taken.some((t) => [...ws].filter((w) => t.has(w)).length >= Math.ceil(ws.size / 2))) continue;
    taken.push(ws);
    items.push({ text, why, group: PACK_GROUPS.includes(x.group as PackGroup) ? (x.group as PackGroup) : "other", have: null, done: false, ai: true });
    if (items.length === 6) break;
  }
  const tip = typeof o.tip === "string" ? o.tip.replace(/\s+/g, " ").trim().slice(0, 400) : "";
  return { items, tip: tip && !bad(tip) ? tip : null };
}

/**
 * A fresh list over the old one: what's ticked stays ticked, what the user wrote themselves stays (it has no
 * reason next to it), and the AI's ideas stay unless new ones came.
 */
export function mergePack(old: PackItem[], fresh: PackItem[]): PackItem[] {
  const done = new Set(old.filter((i) => i.done).map((i) => fold(i.text)));
  const has = new Set(fresh.map((i) => fold(i.text)));
  const newIdeas = fresh.some((i) => i.ai);
  const keep = old.filter((i) => !has.has(fold(i.text)) && (i.ai ? !newIdeas : !i.why));
  // Water depends on the length and the heat: "Water, 1.5 l" stays ticked when it becomes "Water, 2 l".
  const water = [...done].some((t) => t.startsWith("water,"));
  return [...fresh.map((i) => ({ ...i, done: done.has(fold(i.text)) || (water && /^Water,/.test(i.text)) })), ...keep];
}

/** A packing list from the browser, checked before it's stored. */
export function cleanPack(v: unknown): PackItem[] | null {
  if (!Array.isArray(v)) return null;
  const out: PackItem[] = [];
  for (const x of v.slice(0, 60)) {
    const i = (x && typeof x === "object" ? x : {}) as Partial<PackItem>;
    const text = typeof i.text === "string" ? i.text.trim().slice(0, 80) : "";
    if (!text) continue;
    out.push({
      text,
      why: typeof i.why === "string" ? i.why.slice(0, 120) : "",
      group: PACK_GROUPS.includes(i.group as PackGroup) ? (i.group as PackGroup) : "other",
      have: typeof i.have === "boolean" ? i.have : null,
      done: i.done === true,
      ai: i.ai === true,
    });
  }
  return out;
}

// ---- closed paths (PZS) ----------------------------------------------------------------------

export type Closure = { region: string; name: string; url: string | null };
/** Closed paths that name the summit or the start ("Storžič", "Mače"). */
export function closuresFor(list: Closure[], names: (string | null | undefined)[]): Closure[] {
  const keys = names.map((n) => fold(n ?? "")).filter((n) => n.length >= 3);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return list.filter((c) => keys.some((k) => new RegExp(`(^|[^a-z])${esc(k)}([^a-z]|$)`).test(fold(c.name))));
}
