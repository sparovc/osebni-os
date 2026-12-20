/**
 * Student meals (študentski boni): the restaurants listed on studentska-prehrana.si, their opening
 * hours and today's menu. Pure helpers (no database or network), so they can be tested.
 */
import { decode } from "./kitchen";

export type Place = {
  id: number;
  name: string;
  address: string;
  city: string;
  lat: number;
  lon: number;
  /** The full price of the meal. */
  price: number;
  /** What the student pays (doplačilo); the subsidy covers the rest. */
  supplement: number;
  services: number[];
};

/** The site's filters ("service-N" on each restaurant), the ones worth showing. */
export const SERVICES: Record<number, string> = {
  1: "Vegetarian",
  5: "Delivery",
  7: "Salad bar",
  8: "Accessible",
  9: "Student perks",
  10: "Coeliac-friendly",
};

/** Opening hours, Monday first: minutes from midnight; [] = closed, null = not given. */
export type Week = ([number, number][] | null)[];

export type Dish = {
  name: string;
  soup: string | null;
  salad: string | null;
  dessert: string | null;
  /** Other parts, when the menu doesn't use the usual soup, salad, dessert lines. */
  extra: string[];
  tags: string[];
};

export type Details = { phone: string | null; hours: Week | null; menu: Dish[]; noMenu: boolean };

const num = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

const SMALL = new Set(["in", "z", "s", "na", "v", "pri", "ob", "pod", "za", "pr", "and", "the", "of", "d.o.o.", "s.p."]);

/** "KITAJSKA RESTAVRACIJA AZIJA" → "Kitajska Restavracija Azija"; names already in mixed case stay. */
export function niceName(s: string) {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t || /[a-zčšžćđ]/.test(t)) return t;
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/(^|[-/(.'’])([a-zčšžćđ])/g, (_, a: string, b: string) => a + b.toUpperCase())))
    .join(" ");
}

/** "FALAFEL SENDVIČ" → "Falafel sendvič". */
export function dishName(s: string) {
  const t = s.replace(/\s+/g, " ").trim();
  if (!t || /[a-zčšžćđ]/.test(t)) return t;
  const l = t.toLowerCase();
  return l.charAt(0).toUpperCase() + l.slice(1);
}

/** The restaurant list page (/sl/restaurant): each restaurant is a row with data-* attributes. */
export function parsePlaces(html: string): Place[] {
  const out: Place[] = [];
  const seen = new Set<number>();
  for (const m of html.matchAll(/<div class="row restaurant-row([^"]*)"([^>]*)>/g)) {
    const attrs = m[2];
    const a = (k: string) => decode(attrs.match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? "");
    const id = Number(a("posid"));
    const lat = num(a("lat"));
    const lon = num(a("lon"));
    if (!(id > 0) || seen.has(id) || !lat || !lon || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    seen.add(id);
    const price = num(a("cena"));
    const supplement = num(a("doplacilo"));
    // The heading's name is often in better case than data-lokal; the <small><i> line has the post code.
    const rest = html.slice(m.index! + m[0].length, m.index! + m[0].length + 5000);
    const next = rest.indexOf("restaurant-row");
    const own = next > 0 ? rest.slice(0, next) : rest;
    const heading = own.match(/<h2[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/)?.[1];
    const addr = own.match(/<small>\s*<i>([\s\S]*?)<\/i>\s*<\/small>/)?.[1];
    out.push({
      id,
      name: niceName(decode(heading ?? "") || a("lokal")).slice(0, 120),
      address: (decode(addr ?? "") || a("naslov")).slice(0, 160),
      city: niceName(a("city")).slice(0, 60),
      lat,
      lon,
      price: Number.isFinite(price) && price >= 0 ? price : 0,
      supplement: Number.isFinite(supplement) && supplement >= 0 ? supplement : 0,
      services: [...m[1].matchAll(/service-(\d+)/g)].map((s) => Number(s[1])),
    });
  }
  return out;
}

// A label may carry text before it ("Delovni čas Ponedeljek"), and one may name several ("Nedelja and Prazniki").
const DAY_LABELS: [RegExp, number[]][] = [
  [/ponedeljek/, [0]],
  [/torek/, [1]],
  [/sreda/, [2]],
  [/cetrtek/, [3]],
  [/petek/, [4]],
  [/med tednom|delavnik|pon(edeljek)?\s*[-–]\s*pet/, [0, 1, 2, 3, 4]],
  [/sobota/, [5]],
  [/nedelja|prazniki/, [6]],
];
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const TIME = String.raw`\d{1,2}[:.]\d{2}\s*[-–]\s*\d{1,2}[:.]\d{2}`;
const VALUE = new RegExp(String.raw`zaprto|${TIME}(?:\s*(?:,|in|/|;)\s*${TIME})*`, "i");

/** "11:00 - 22:00", "10:00 - 14:00, 17:00 - 22:00", "Zaprto" → minutes; a close past midnight runs on. */
export function parseRanges(v: string): [number, number][] | null {
  if (/zaprto/i.test(v)) return [];
  const out: [number, number][] = [];
  for (const m of v.matchAll(/(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/g)) {
    const a = Number(m[1]) * 60 + Number(m[2]);
    let b = Number(m[3]) * 60 + Number(m[4]);
    if (a > 1440 || b > 1440) continue;
    if (b <= a) b += 1440;
    out.push([a, b]);
  }
  return out.length ? out : null;
}

function weekFrom(pairs: [string, string][]): Week | null {
  const week: Week = [null, null, null, null, null, null, null];
  let any = false;
  for (const [label, value] of pairs) {
    const l = plain(label);
    const days = [...new Set(DAY_LABELS.filter(([re]) => re.test(l)).flatMap(([, d]) => d))];
    const r = parseRanges(value);
    if (!days.length || !r) continue;
    for (const d of days) week[d] = r;
    any = true;
  }
  return any ? week : null;
}

/**
 * Opening hours from a restaurant's page. The block next to the menu lists each day ("Ponedeljek :
 * 11:00 - 22:00") or "Med tednom / Sobota / Nedelja"; the box lower down has labels and times in
 * two columns ("Med tednom : Sobota : Nedelja and Prazniki :" then the times).
 */
export function parseHours(html: string): Week | null {
  const top = html.search(/<h4>\s*Delovni čas\s*<\/h4>/);
  if (top >= 0) {
    const end = html.indexOf('id="menu-list"', top);
    const text = decode(html.slice(top, end > top ? end : top + 4000).replace(/<br\s*\/?>/gi, " | "));
    const pairs: [string, string][] = [];
    const re = new RegExp(String.raw`([A-Za-zČŠŽčšž ]+?)\s*:\s*(?:\|\s*)?(${VALUE.source})`, "gi");
    for (const m of text.matchAll(re)) pairs.push([m[1].replace(/^.*\|/, "").trim(), m[2]]);
    const w = weekFrom(pairs);
    if (w) return w;
  }
  const box = html.search(/<h2>\s*Delovni čas\s*<\/h2>/);
  if (box >= 0) {
    const part = html.slice(box, box + 3000);
    const cols = [...part.matchAll(/<div class="col-md-\d+[^"]*">([\s\S]*?)<\/div>/g)].map((c) =>
      [...c[1].matchAll(/<p>([\s\S]*?)<\/p>/g)].map((p) => decode(p[1])),
    );
    if (cols.length >= 2) {
      const labels = cols[0].map((l) => l.replace(/:\s*$/, ""));
      return weekFrom(labels.map((l, i) => [l, cols[1][i] ?? ""]));
    }
  }
  return null;
}

const TAGS: Record<string, string> = {
  meat: "Meat",
  vegetarian: "Vegetarian",
  fish: "Fish",
  coeliac: "Coeliac-friendly",
  fastfood: "Fast food",
  saladbar: "Salad bar",
};

const junk = (s: string) => s.length < 2 || /^[\d\s.,/-]+$/.test(s) || !/[a-zčšžćđ]/i.test(s);

/** Today's menu from a restaurant's page: dish, then the soup, salad and dessert lines. */
export function parseMenu(html: string): { menu: Dish[]; noMenu: boolean } {
  const start = html.indexOf('id="menu-list"');
  if (start < 0) return { menu: [], noMenu: false };
  const end = html.indexOf('id="information"', start);
  const part = html.slice(start, end > start ? end : start + 300_000);
  const menu: Dish[] = [];
  for (const chunk of part.split(/class="shadow-wrapper"/).slice(1)) {
    const strong = chunk.match(/<strong[^>]*>([\s\S]*?)<\/strong>/);
    if (!strong) continue;
    const name = dishName(decode(strong[1]).replace(/^\d+\s*/, "")).slice(0, 160);
    if (!name) continue;
    const ul = chunk.match(/<ul[^>]*>([\s\S]*?)<\/ul>/)?.[1] ?? "";
    const lines = [...ul.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((li) => dishName(decode(li[1])).slice(0, 120));
    const ok = (s: string | undefined) => (s && !junk(s) ? s : null);
    const usual = lines.length === 3;
    const tags = [
      ...new Set(
        [...chunk.matchAll(/src="\/Images\/icn([a-z]+)\.png"/g)].map((t) => TAGS[t[1]]).filter((t): t is string => Boolean(t)),
      ),
    ];
    menu.push({
      name,
      soup: usual ? ok(lines[0]) : null,
      salad: usual ? ok(lines[1]) : null,
      dessert: usual ? ok(lines[2]) : null,
      extra: usual ? [] : lines.filter((l) => !junk(l)),
      tags,
    });
    if (menu.length >= 60) break;
  }
  return { menu, noMenu: !menu.length && /nima vpisanih menijev/i.test(part) };
}

export function parseDetails(html: string): Details {
  const head = html.slice(0, Math.max(0, html.indexOf("Doplačilo")) || 200_000);
  const phone = head.match(/\(\s*(\+?\d[\d\s/-]{5,18}\d)\s*\)/)?.[1]?.replace(/\s+/g, " ") ?? null;
  return { phone, hours: parseHours(html), ...parseMenu(html) };
}

/* ---------- time ---------- */

export const TZ = "Europe/Ljubljana";

/** Wall-clock parts in Slovenia: day 0 = Monday. */
export function localParts(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), day, min: Number(p.hour) * 60 + Number(p.minute) };
}

export const localDay = (d: Date) => {
  const p = localParts(d);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
};

/** Easter Sunday (Gregorian), as [month, day]. */
function easter(y: number): [number, number] {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return [month, ((h + l - 7 * m + 114) % 31) + 1];
}

const FIXED = ["1-1", "1-2", "2-8", "4-27", "5-1", "5-2", "6-25", "8-15", "10-31", "11-1", "12-25", "12-26"];

/** Slovenian public holidays (dela prosti dnevi), when restaurants keep their Sunday hours. */
export function isHoliday(y: number, m: number, d: number) {
  if (FIXED.includes(`${m}-${d}`)) return true;
  const [em, ed] = easter(y);
  const monday = new Date(Date.UTC(y, em - 1, ed + 1));
  return monday.getUTCMonth() + 1 === m && monday.getUTCDate() === d;
}

const hm = (min: number) => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const WEEKDAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type OpenState = { open: boolean | null; text: string };

/** "Open · until 22:00", "Closed · opens 15:00", "Closed · opens tomorrow 11:00", "Hours unknown". */
export function openState(week: Week | null, now: Date): OpenState {
  if (!week) return { open: null, text: "Hours unknown" };
  const at = localParts(now);
  const dayOf = (offset: number) => {
    const t = new Date(Date.UTC(at.y, at.m - 1, at.d + offset));
    const wd = (at.day + offset + 7 * 10) % 7;
    return isHoliday(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()) ? 6 : wd;
  };
  const today = week[dayOf(0)];
  const yesterday = week[dayOf(-1)];
  // Still open from yesterday evening (e.g. until 01:00)?
  for (const [, b] of yesterday ?? []) if (b > 1440 && at.min < b - 1440) return { open: true, text: `Open · until ${hm(b)}` };
  for (const [a, b] of today ?? []) {
    if (at.min >= a && at.min < b) return { open: true, text: b - at.min <= 45 ? `Closes soon · ${hm(b)}` : `Open · until ${hm(b)}` };
  }
  const later = (today ?? []).filter(([a]) => a > at.min).sort((x, y) => x[0] - y[0])[0];
  if (later) return { open: false, text: `Closed · opens ${hm(later[0])}` };
  for (let off = 1; off <= 7; off++) {
    const r = week[dayOf(off)];
    if (r == null) continue;
    if (r.length) {
      const when = off === 1 ? "tomorrow" : WEEKDAY[(at.day + off) % 7];
      return { open: false, text: `Closed · opens ${when} ${hm(Math.min(...r.map(([a]) => a)))}` };
    }
  }
  return { open: today ? false : null, text: today ? "Closed today" : "Hours unknown" };
}

/* ---------- distance ---------- */

export function distKm(a: [number, number], b: [number, number]) {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLon = ((b[1] - a[1]) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "350 m", "1.2 km", "14 km". */
export function fmtKm(km: number) {
  if (km < 0.975) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** "3.81 €", or "Free" when nothing is paid. */
export const eur = (n: number) => (n > 0 ? `${n.toFixed(2)} €` : "Free");
