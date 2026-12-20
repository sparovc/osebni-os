/**
 * Music: what you listen to (from ListenBrainz, which can record Spotify plays), albums to listen to,
 * and a vinyl wishlist with prices from Discogs. Pure helpers only (parsing and wording), so they can
 * be tested without a network.
 */

/** ListenBrainz statistics ranges (worked out once a day). */
export type Period = "this_week" | "this_month" | "this_year" | "all_time";
export const PERIODS: { id: Period; label: string }[] = [
  { id: "this_week", label: "This week" },
  { id: "this_month", label: "This month" },
  { id: "this_year", label: "This year" },
  { id: "all_time", label: "All time" },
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
  /** The album's page (MusicBrainz). The column kept its first name. */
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
const arr = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
const txt = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const https = (v: unknown) => {
  const s = txt(v, 600);
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null;
};
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mbid = (v: unknown) => {
  const s = txt(v, 40);
  return MBID.test(s) ? s.toLowerCase() : null;
};

// ---------------------------------------------------------------- ListenBrainz

/** A front cover from the Cover Art Archive, when ListenBrainz knows one (caa_release_mbid + caa_id). */
export function caaCover(o: unknown, size: 250 | 500 = 250): string | null {
  const m = obj(o);
  const rel = mbid(m.caa_release_mbid);
  const id = num(m.caa_id);
  return rel && id ? `https://coverartarchive.org/release/${rel}/${id}-${size}.jpg` : null;
}

/** ListenBrainz's answers in plain words. */
export function lbError(status: number, j: unknown): string | null {
  if (status >= 200 && status < 300) return null;
  if (status === 404) return "ListenBrainz doesn't know that username.";
  if (status === 429) return "ListenBrainz says: too many requests. Try again in a minute.";
  const msg = txt(obj(j).error, 160);
  if (status >= 500) return "ListenBrainz is having trouble right now. Try again later.";
  return msg ? `ListenBrainz: ${msg}` : `ListenBrainz answered HTTP ${status}.`;
}

function listen(l: J, nowPlaying: boolean): Track | null {
  const t = obj(l.track_metadata);
  const m = obj(t.mbid_mapping);
  const artist = txt(t.artist_name, 200);
  const name = txt(t.track_name, 200);
  if (!artist || !name) return null;
  const rec = mbid(m.recording_mbid) ?? mbid(obj(t.additional_info).recording_mbid);
  const at = num(l.listened_at);
  return {
    artist,
    name,
    album: txt(t.release_name, 200),
    cover: caaCover(m),
    url: rec ? `https://musicbrainz.org/recording/${rec}` : null,
    nowPlaying,
    at: !nowPlaying && at ? new Date(at * 1000).toISOString() : null,
  };
}

/** GET /1/user/{name}/listens: newest first. */
export function parseListens(j: unknown): Track[] {
  return arr(obj(obj(j).payload).listens)
    .map((l) => listen(l, false))
    .filter((t): t is Track => t !== null);
}

/** GET /1/user/{name}/playing-now: at most one listen, without a time. */
export function parsePlayingNow(j: unknown): Track | null {
  const p = obj(obj(j).payload);
  const l = arr(p.listens)[0];
  return l ? listen(l, true) : null;
}

/** /1/stats/user/{name}/artists (an empty answer, 204, means not worked out yet). */
export function parseTopArtists(j: unknown): TopArtist[] {
  return arr(obj(obj(j).payload).artists)
    .map((a) => {
      const id = mbid(a.artist_mbid) ?? mbid(Array.isArray(a.artist_mbids) ? a.artist_mbids[0] : null);
      return { name: txt(a.artist_name, 200), plays: num(a.listen_count) ?? 0, url: id ? `https://musicbrainz.org/artist/${id}` : null };
    })
    .filter((a) => a.name);
}

/** /1/stats/user/{name}/release-groups: albums, with covers. */
export function parseTopAlbums(j: unknown): TopAlbum[] {
  return arr(obj(obj(j).payload).release_groups)
    .map((a) => {
      const rg = mbid(a.release_group_mbid);
      return {
        artist: txt(a.artist_name, 200),
        name: txt(a.release_group_name, 200),
        plays: num(a.listen_count) ?? 0,
        cover: caaCover(a),
        url: rg ? `https://musicbrainz.org/release-group/${rg}` : null,
      };
    })
    .filter((a) => a.name && a.artist);
}

/** /1/stats/user/{name}/recordings. */
export function parseTopTracks(j: unknown): TopTrack[] {
  return arr(obj(obj(j).payload).recordings)
    .map((t) => {
      const rec = mbid(t.recording_mbid);
      return { artist: txt(t.artist_name, 200), name: txt(t.track_name, 200), plays: num(t.listen_count) ?? 0, url: rec ? `https://musicbrainz.org/recording/${rec}` : null };
    })
    .filter((t) => t.name && t.artist);
}

// ---------------------------------------------------------------- MusicBrainz

export type MbAlbum = { id: string; artist: string; title: string; year: number | null; type: string | null; score: number; cover: string; url: string };

/** /ws/2/release-group?query=…&fmt=json: albums by name, best match first. */
export function parseMbReleaseGroups(j: unknown): MbAlbum[] {
  return arr(obj(j)["release-groups"])
    .map((r): MbAlbum | null => {
      const id = mbid(r.id);
      const title = txt(r.title, 200);
      if (!id || !title) return null;
      const artist = arr(r["artist-credit"])
        .map((c) => txt(c.name, 120) + (typeof c.joinphrase === "string" ? c.joinphrase.slice(0, 20) : ""))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      const year = num(txt(r["first-release-date"], 10).slice(0, 4));
      return {
        id,
        artist,
        title,
        year,
        type: txt(r["primary-type"], 30) || null,
        score: num(r.score) ?? 0,
        cover: `https://coverartarchive.org/release-group/${id}/front-250`,
        url: `https://musicbrainz.org/release-group/${id}`,
      };
    })
    .filter((x): x is MbAlbum => x !== null);
}

/** The search hit that is really this album: same title and artist (ignoring edition notes), an album. */
export function bestAlbum(hits: MbAlbum[], want: { artist: string; title: string }): MbAlbum | null {
  const ok = hits.filter((h) => h.score >= 70 && albumKey(h.title) === albumKey(want.title) && albumKey(h.artist).includes(albumKey(want.artist)));
  return ok.find((h) => h.type === "Album") ?? ok[0] ?? null;
}

/** Search text for MusicBrainz (Lucene): quotes and backslashes escaped. */
export const mbQuery = (artist: string, title: string) => {
  const q = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
  return `releasegroup:${q(title)} AND artist:${q(artist)}`;
};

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
