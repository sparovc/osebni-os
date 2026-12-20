/**
 * Music: what you listen to (from Last.fm), albums to listen to, and a vinyl wishlist with prices
 * from Discogs. Pure helpers only (parsing and wording), so they can be tested without a network.
 */

export type Period = "7day" | "1month" | "12month" | "overall";
export const PERIODS: { id: Period; label: string }[] = [
  { id: "7day", label: "Week" },
  { id: "1month", label: "Month" },
  { id: "12month", label: "Year" },
  { id: "overall", label: "All time" },
];
export const isPeriod = (v: unknown): v is Period => PERIODS.some((p) => p.id === v);

export type Track = { artist: string; name: string; album: string; cover: string | null; url: string | null; nowPlaying: boolean; at: string | null };
export type TopArtist = { name: string; plays: number; url: string | null };
export type TopAlbum = { artist: string; name: string; plays: number; cover: string | null; url: string | null };
export type TopTrack = { artist: string; name: string; plays: number; url: string | null };

export type Album = {
  id: string;
  artist: string;
  title: string;
  link: string | null;
  note: string | null;
  status: "queue" | "heard";
  rating: number | null;
  cover: string | null;
  plays: number | null;
  lfm_url: string | null;
  from_ai: boolean;
  created_at: string;
  heard_at: string | null;
};

export type Vinyl = {
  id: string;
  artist: string;
  title: string;
  discogs_kind: "release" | "master" | null;
  discogs_id: number | null;
  release_id: number | null;
  format: string | null;
  year: number | null;
  cover: string | null;
  link: string | null;
  note: string | null;
  max_price: number | null;
  lowest: number | null;
  prev_lowest: number | null;
  for_sale: number | null;
  checked_at: string | null;
  check_error: string | null;
  got: boolean;
  got_price: number | null;
  got_at: string | null;
  created_at: string;
};

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
/** Last.fm sends one item as an object instead of a list, and no items as "". */
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : v && typeof v === "object" ? [obj(v)] : []);
const txt = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const https = (v: unknown) => {
  const s = txt(v, 600);
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null;
};

/** Last.fm's grey star stands in for every artist picture since 2019, and for missing covers. */
const PLACEHOLDER = "2a96cbd8b46e442fc41c2b86b821562f";

/** The biggest real picture in a Last.fm image list. */
export function lastfmImage(images: unknown): string | null {
  const list = arr(images);
  for (const size of ["extralarge", "large", "mega", "medium", "small", ""]) {
    const hit = list.find((i) => (size ? i.size === size : true) && https(i["#text"]));
    const url = hit ? https(hit["#text"]) : null;
    if (url && !url.includes(PLACEHOLDER)) return url;
  }
  return null;
}

/** Last.fm's error codes in plain words. */
export function lastfmError(j: unknown): string | null {
  const o = obj(j);
  const code = num(o.error) ?? num(obj(o.error).code);
  if (code == null) return null;
  const msg = txt(o.message, 160) || txt(obj(o.error)["#text"], 160);
  if (code === 6) return "Last.fm doesn't know that username.";
  if (code === 10 || code === 26) return "The site's Last.fm API key isn't valid.";
  if (code === 17) return "That profile hides its listening: turn off \"Hide recent listening\" in Last.fm's privacy settings.";
  if (code === 29) return "Last.fm says: too many requests. Try again in a minute.";
  if (code === 8 || code === 11 || code === 16) return "Last.fm is having trouble right now. Try again later.";
  return msg ? `Last.fm: ${msg}` : `Last.fm error ${code}.`;
}

export function parseRecent(j: unknown): { total: number; tracks: Track[] } {
  const r = obj(obj(j).recenttracks);
  const tracks = arr(r.track)
    .map((t) => {
      const uts = num(obj(t.date).uts);
      return {
        artist: txt(obj(t.artist)["#text"], 200) || txt(obj(t.artist).name, 200),
        name: txt(t.name, 200),
        album: txt(obj(t.album)["#text"], 200),
        cover: lastfmImage(t.image),
        url: https(t.url),
        nowPlaying: obj(t["@attr"]).nowplaying === "true",
        at: uts ? new Date(uts * 1000).toISOString() : null,
      };
    })
    .filter((t) => t.name && t.artist);
  return { total: num(obj(r["@attr"]).total) ?? 0, tracks };
}

export function parseTopArtists(j: unknown): TopArtist[] {
  return arr(obj(obj(j).topartists).artist)
    .map((a) => ({ name: txt(a.name, 200), plays: num(a.playcount) ?? 0, url: https(a.url) }))
    .filter((a) => a.name);
}

export function parseTopAlbums(j: unknown): TopAlbum[] {
  return arr(obj(obj(j).topalbums).album)
    .map((a) => ({
      artist: txt(obj(a.artist).name, 200) || txt(a.artist, 200),
      name: txt(a.name, 200),
      plays: num(a.playcount) ?? 0,
      cover: lastfmImage(a.image),
      url: https(a.url),
    }))
    .filter((a) => a.name && a.artist);
}

export function parseTopTracks(j: unknown): TopTrack[] {
  return arr(obj(obj(j).toptracks).track)
    .map((t) => ({ artist: txt(obj(t.artist).name, 200) || txt(t.artist, 200), name: txt(t.name, 200), plays: num(t.playcount) ?? 0, url: https(t.url) }))
    .filter((t) => t.name && t.artist);
}

/** album.getInfo: the cover, the page, and (with a username) how often that user played it. */
export function parseAlbumInfo(j: unknown): { artist: string; title: string; cover: string | null; url: string | null; plays: number | null; tags: string[] } | null {
  const a = obj(obj(j).album);
  const title = txt(a.name, 200);
  if (!title) return null;
  return {
    artist: txt(a.artist, 200) || txt(obj(a.artist).name, 200),
    title,
    cover: lastfmImage(a.image),
    url: https(a.url),
    plays: num(a.userplaycount),
    tags: arr(obj(a.tags).tag)
      .map((t) => txt(t.name, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 4),
  };
}

/** "5 min ago", "2 h ago", "Yesterday 21:40", "Mon 14:05", "3 Dec". */
export function ago(iso: string | null, now = new Date()): string {
  if (!iso) return "";
  const t = new Date(iso);
  const min = Math.round((now.getTime() - t.getTime()) / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  if (min < 6 * 60) return `${Math.floor(min / 60)} h ago`;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Ljubljana" }).format(d);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
  const days = Math.round((Date.parse(`${day(now)}T12:00:00Z`) - Date.parse(`${day(t)}T12:00:00Z`)) / 864e5);
  if (days === 0) return `Today ${hm}`;
  if (days === 1) return `Yesterday ${hm}`;
  if (days < 7) return `${new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", weekday: "short" }).format(t)} ${hm}`;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", day: "numeric", month: "short" }).format(t);
}

/** "Nirvana - Nevermind", "Nirvana – Nevermind", "Nevermind by Nirvana" → artist and title. */
export function splitArtistTitle(text: string): { artist: string; title: string } | null {
  const s = text.replace(/\s+/g, " ").trim();
  let m = s.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim().slice(0, 200), title: m[2].trim().slice(0, 200) };
  m = s.match(/^(.+?)\s+by\s+(.+)$/i);
  if (m) return { artist: m[2].trim().slice(0, 200), title: m[1].trim().slice(0, 200) };
  return null;
}

/** For comparing names: no accents, case, "The", edition notes in brackets or remaster tails. */
export function albumKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[([][^)\]]*(edition|remaster|deluxe|version|expanded|anniversary|mono|stereo|bonus)[^)\]]*[)\]]/g, " ")
    .replace(/\s[-–—]\s.*(remaster|edition|version).*$/g, " ")
    .replace(/&/g, " and ")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const sameAlbum = (a: { artist: string; title: string }, b: { artist: string; title: string }) =>
  albumKey(a.artist) === albumKey(b.artist) && albumKey(a.title) === albumKey(b.title);

// ---------------------------------------------------------------- Discogs

/** discogs.com/release/123-Artist-Title, /de/master/456, /sell/release/123, /Artist-Title/release/123. */
export function parseDiscogsUrl(raw: string): { kind: "release" | "master"; id: number } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)discogs\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(release|master)(?:\/view)?\/(\d{1,10})(?:[-/]|$)/i);
  if (!m) return null;
  const id = Number(m[2]);
  return id > 0 ? { kind: m[1].toLowerCase() as "release" | "master", id } : null;
}

/** "Nirvana (2)" → "Nirvana": Discogs numbers artists that share a name. */
const artistName = (v: unknown) => txt(v, 200).replace(/\s\(\d+\)$/, "").replace(/\*$/, "");

function artists(list: unknown): string {
  const out: string[] = [];
  for (const a of arr(list)) {
    const name = artistName(a.anv) || artistName(a.name);
    if (!name) continue;
    out.push(name);
    const join = txt(a.join, 10);
    if (join && join !== ",") out.push(join);
  }
  return out
    .join(" ")
    .replace(/\s+,/g, ",")
    .replace(/\s+(&|and|feat\.?|vs\.?|with|x|,)$/i, "")
    .slice(0, 200);
}

const cover = (j: J) => {
  const imgs = arr(j.images);
  const primary = imgs.find((i) => i.type === "primary") ?? imgs[0];
  return (primary && (https(primary.uri150) || https(primary.uri))) || https(j.thumb) || null;
};

export type DiscogsItem = {
  kind: "release" | "master";
  id: number;
  artist: string;
  title: string;
  year: number | null;
  format: string | null;
  country: string | null;
  cover: string | null;
  url: string;
  mainRelease: number | null;
  lowest: number | null;
  forSale: number | null;
};

/** "Vinyl, LP, Album, Reissue" (or "2×Vinyl, LP"). */
function formats(list: unknown): string | null {
  const parts = arr(list).map((f) => {
    const qty = num(f.qty);
    const name = txt(f.name, 40);
    const desc = (Array.isArray(f.descriptions) ? f.descriptions : []).map((d) => txt(d, 30)).filter(Boolean);
    return [(qty && qty > 1 ? `${qty}×` : "") + name, ...desc].filter(Boolean).join(", ");
  });
  return parts.filter(Boolean).join(" + ").slice(0, 120) || null;
}

export function parseDiscogsRelease(j: unknown): DiscogsItem | null {
  const o = obj(j);
  const id = num(o.id);
  const title = txt(o.title, 200);
  if (!id || !title) return null;
  const year = num(o.year);
  return {
    kind: "release",
    id,
    artist: artists(o.artists) || txt(o.artists_sort, 200),
    title,
    year: year && year > 1800 ? year : null,
    format: formats(o.formats),
    country: txt(o.country, 40) || null,
    cover: cover(o),
    url: https(o.uri) ?? `https://www.discogs.com/release/${id}`,
    mainRelease: null,
    lowest: num(o.lowest_price),
    forSale: num(o.num_for_sale),
  };
}

export function parseDiscogsMaster(j: unknown): DiscogsItem | null {
  const o = obj(j);
  const id = num(o.id);
  const title = txt(o.title, 200);
  if (!id || !title) return null;
  const year = num(o.year);
  return {
    kind: "master",
    id,
    artist: artists(o.artists),
    title,
    year: year && year > 1800 ? year : null,
    format: null,
    country: null,
    cover: cover(o),
    url: https(o.uri) ?? `https://www.discogs.com/master/${id}`,
    mainRelease: num(o.main_release),
    lowest: num(o.lowest_price),
    forSale: num(o.num_for_sale),
  };
}

/** /marketplace/stats/{release}: the cheapest copy for sale now (null when none is). */
export function parseDiscogsStats(j: unknown): { lowest: number | null; currency: string | null; forSale: number; blocked: boolean } {
  const o = obj(j);
  const lp = obj(o.lowest_price);
  return {
    lowest: num(lp.value),
    currency: txt(lp.currency, 5) || null,
    forSale: num(o.num_for_sale) ?? 0,
    blocked: o.blocked_from_sale === true,
  };
}

/** /database/search results ("Artist - Title" in one field). */
export function parseDiscogsSearch(j: unknown): DiscogsItem[] {
  return arr(obj(j).results)
    .map((r): DiscogsItem | null => {
      const id = num(r.id);
      const kind = r.type === "master" ? "master" : r.type === "release" ? "release" : null;
      const full = txt(r.title, 300);
      if (!id || !kind || !full) return null;
      const split = full.match(/^(.+?) - (.+)$/);
      const year = num(r.year);
      const uri = txt(r.uri, 300);
      return {
        kind,
        id,
        artist: split ? artistName(split[1]) : "",
        title: split ? split[2] : full,
        year: year && year > 1800 ? year : null,
        format: (Array.isArray(r.format) ? r.format : []).map((f) => txt(f, 30)).filter(Boolean).slice(0, 4).join(", ") || null,
        country: txt(r.country, 40) || null,
        cover: https(r.cover_image) ?? https(r.thumb),
        url: uri.startsWith("/") ? `https://www.discogs.com${uri}` : `https://www.discogs.com/${kind}/${id}`,
        mainRelease: null,
        lowest: null,
        forSale: null,
      };
    })
    .filter((x): x is DiscogsItem => x !== null)
    .slice(0, 8);
}

export const eur = (n: number) => `${n.toFixed(2)} €`;

/** Whether the cheapest copy is at or under the price the user would pay. */
export function priceState(v: Pick<Vinyl, "lowest" | "max_price" | "for_sale">): "under" | "over" | "none" | null {
  if (v.for_sale === 0) return "none";
  if (v.lowest == null) return null;
  if (v.max_price == null) return null;
  return v.lowest <= v.max_price ? "under" : "over";
}

/** Push when the cheapest copy is at or under the target and either newly so or cheaper than before. */
export function vinylAlert(v: { lowest: number | null; prev: number | null; max: number | null }): boolean {
  if (v.lowest == null || v.max == null || v.lowest > v.max) return false;
  return v.prev == null || v.prev > v.max || v.lowest < v.prev;
}

/** AI picks: kept only when they name an artist and a title, and aren't already on the lists. */
export function cleanPicks(j: unknown, known: { artist: string; title: string }[]): { artist: string; title: string; year: number | null; why: string }[] {
  const out: { artist: string; title: string; year: number | null; why: string }[] = [];
  for (const p of arr(obj(j).picks)) {
    const artist = txt(p.artist, 120);
    const title = txt(p.title, 160);
    if (!artist || !title) continue;
    if ([...known, ...out].some((k) => sameAlbum(k, { artist, title }))) continue;
    const year = num(p.year);
    out.push({ artist, title, year: year && year > 1900 && year < 2100 ? year : null, why: txt(p.why, 200) });
  }
  return out.slice(0, 6);
}
