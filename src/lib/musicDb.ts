import { db } from "./db";
import { groqChat, groqConfigured } from "./groq";
import { sendToUser } from "./push";
import {
  albumKey,
  bestAlbum,
  cleanPicks,
  eur,
  lbError,
  mbQuery,
  parseDiscogsMaster,
  parseDiscogsRelease,
  parseDiscogsSearch,
  parseDiscogsStats,
  parseListens,
  parseMbReleaseGroups,
  parsePlayingNow,
  parseTopAlbums,
  parseTopArtists,
  parseTopTracks,
  sameAlbum,
  vinylAlert,
  type Album,
  type DiscogsItem,
  type MbAlbum,
  type Period,
  type TopAlbum,
  type TopArtist,
  type TopTrack,
  type Track,
  type Vinyl,
} from "./music";

type Sql = Awaited<ReturnType<typeof db>>;

export type MusicPrefs = { listenbrainz: string | null; card: boolean };
/** MusicBrainz usernames: almost anything but a slash, up to 64 characters. */
export const LB_USER = /^[^\/\s\p{C}][^\/\p{C}]{0,63}$/u;
export const LIMITS = { albums: 300, vinyl: 150 };

export function cleanMusicPrefs(v: unknown): MusicPrefs {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const name = typeof o.listenbrainz === "string" ? o.listenbrainz.trim() : "";
  return { listenbrainz: LB_USER.test(name) ? name : null, card: o.card !== false };
}

export const configured = () => ({
  discogsSearch: Boolean(process.env.DISCOGS_TOKEN),
  ai: groqConfigured(),
});

/**
 * MusicBrainz and ListenBrainz ask every app to name itself with a way to reach it; this is the
 * site's own address on Vercel when there is one.
 */
const UA = () => {
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return `osebni-os/1.0 ( ${site ? `https://${site}` : "personal dashboard"} )`;
};

// ---------------------------------------------------------------- ListenBrainz

const LB = () => (process.env.LISTENBRAINZ_URL || "https://api.listenbrainz.org").replace(/\/+$/, "");

/** A GET on ListenBrainz's public API (no key needed); null when there's nothing yet (204). */
async function lb(path: string, timeoutMs = 8000): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(`${LB()}${path}`, {
      headers: { "User-Agent": UA(), Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new Error("ListenBrainz didn't answer. Try again later.");
  }
  if (r.status === 204) return null;
  const j = await r.json().catch(() => null);
  const err = lbError(r.status, j);
  if (err) throw new Error(err);
  return j;
}

const userPath = (user: string) => `/1/user/${encodeURIComponent(user)}`;
const statsPath = (user: string, what: string, range: Period, count: number) =>
  `/1/stats/user/${encodeURIComponent(user)}/${what}?range=${range}&count=${count}`;

/** Start of today in Ljubljana, as a Unix time. */
function localMidnight(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Ljubljana", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  const since = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
  return Math.floor(now.getTime() / 1000) - since;
}

export type Recent = { recent: Track[]; today: number; week: number; weekCapped: boolean };
export type Listening = Recent & {
  user: string;
  period: Period;
  artists: TopArtist[];
  albums: TopAlbum[];
  tracks: TopTrack[];
};

const cache = new Map<string, { at: number; data: unknown }>();
function cached<T>(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.data as T);
  return make().then((data) => {
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    return data;
  });
}

const WEEK_MAX = 1000;

/** What's on now, the last plays, and plays today and in the last 7 days: two calls, a minute's cache. */
export function recent(user: string): Promise<Recent> {
  return cached(`recent|${user.toLowerCase()}`, 60_000, async () => {
    const since = Math.floor(Date.now() / 1000) - 7 * 86400;
    const [now, week] = await Promise.all([lb(`${userPath(user)}/playing-now`), lb(`${userPath(user)}/listens?min_ts=${since}&count=${WEEK_MAX}`)]);
    const plays = parseListens(week);
    const midnight = localMidnight() * 1000;
    const playing = parsePlayingNow(now);
    return {
      recent: [...(playing ? [playing] : []), ...plays].slice(0, 12),
      today: plays.filter((t) => t.at && Date.parse(t.at) >= midnight).length,
      week: plays.length,
      weekCapped: plays.length >= WEEK_MAX,
    };
  });
}

/** Top artists, albums and songs of a period. ListenBrainz works them out once a day, so an hour's cache. */
function tops(user: string, period: Period) {
  return cached(`tops|${user.toLowerCase()}|${period}`, 3_600_000, async () => {
    const [artists, albums, tracks] = await Promise.all([
      lb(statsPath(user, "artists", period, 10)),
      lb(statsPath(user, "release-groups", period, 12)),
      lb(statsPath(user, "recordings", period, 10)),
    ]);
    return { artists: parseTopArtists(artists), albums: parseTopAlbums(albums), tracks: parseTopTracks(tracks) };
  });
}

export async function listening(user: string, period: Period): Promise<Listening> {
  const [r, t] = await Promise.all([recent(user), tops(user, period)]);
  return { user, period, ...r, ...t };
}

/** Checks a username before it is saved. */
export async function checkListenBrainzUser(user: string) {
  await lb(`${userPath(user)}/listen-count`, 6000);
}

/** How often the user played each album, ever (from the daily statistics, top 1000). */
function albumPlays(user: string): Promise<Map<string, number>> {
  return cached(`plays|${user.toLowerCase()}`, 6 * 3_600_000, async () => {
    const all = parseTopAlbums(await lb(statsPath(user, "release-groups", "all_time", 1000), 10000));
    return new Map(all.map((a) => [`${albumKey(a.artist)}|${albumKey(a.name)}`, a.plays]));
  });
}
const playsOf = (m: Map<string, number>, a: { artist: string; title: string }) => m.get(`${albumKey(a.artist)}|${albumKey(a.title)}`) ?? 0;

// ---------------------------------------------------------------- MusicBrainz

const MB = () => (process.env.MUSICBRAINZ_URL || "https://musicbrainz.org").replace(/\/+$/, "");
let mbTurn = Promise.resolve();

/** Finds an album on MusicBrainz (one request a second, as it asks); null when there's no such album. */
async function mbAlbum(artist: string, title: string): Promise<MbAlbum | null> {
  const turn = mbTurn.then(() => new Promise<void>((ok) => setTimeout(ok, 1100)));
  const mine = mbTurn;
  mbTurn = turn;
  await mine;
  const q = new URLSearchParams({ query: mbQuery(artist, title), fmt: "json", limit: "5" });
  const r = await fetch(`${MB()}/ws/2/release-group/?${q}`, {
    headers: { "User-Agent": UA(), Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`MusicBrainz answered HTTP ${r.status}.`);
  return bestAlbum(parseMbReleaseGroups(await r.json()), { artist, title });
}

// ---------------------------------------------------------------- Discogs

const DISCOGS = () => (process.env.DISCOGS_URL || "https://api.discogs.com").replace(/\/+$/, "");

async function discogs(path: string): Promise<unknown> {
  const token = process.env.DISCOGS_TOKEN;
  let r: Response;
  try {
    r = await fetch(`${DISCOGS()}${path}`, {
      headers: {
        "User-Agent": "osebni-os/1.0 (personal dashboard)",
        Accept: "application/vnd.discogs.v2.discogs+json",
        ...(token ? { Authorization: `Discogs token=${token}` } : {}),
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch {
    throw new Error("Discogs didn't answer. Try again later.");
  }
  if (r.status === 404) throw new Error("Discogs doesn't have that record.");
  if (r.status === 429) throw new Error("Discogs says: too many requests. Try again in a minute.");
  if (r.status === 401) throw new Error(token ? "The site's Discogs token isn't valid." : "Discogs search needs a token on the site.");
  if (!r.ok) throw new Error(`Discogs answered HTTP ${r.status}.`);
  return r.json();
}

/** A release or master by its Discogs link; a master's prices come from its main release. */
export async function discogsLookup(ref: { kind: "release" | "master"; id: number }): Promise<DiscogsItem> {
  const item =
    ref.kind === "release"
      ? parseDiscogsRelease(await discogs(`/releases/${ref.id}?curr_abbr=EUR`))
      : parseDiscogsMaster(await discogs(`/masters/${ref.id}`));
  if (!item) throw new Error("Discogs sent something unexpected.");
  return item;
}

export async function discogsSearch(q: string): Promise<DiscogsItem[]> {
  if (!process.env.DISCOGS_TOKEN) throw new Error("Discogs search needs a token on the site. Paste a Discogs link instead.");
  const p = new URLSearchParams({ q, type: "release", format: "Vinyl", per_page: "8" });
  return parseDiscogsSearch(await discogs(`/database/search?${p}`));
}

async function stats(releaseId: number) {
  return parseDiscogsStats(await discogs(`/marketplace/stats/${releaseId}?curr_abbr=EUR`));
}

// ---------------------------------------------------------------- the user's lists

const n = (v: unknown) => (v == null ? null : Number(v));

function albumRow(r: Record<string, unknown>): Album {
  return {
    id: String(r.id),
    artist: String(r.artist),
    title: String(r.title),
    link: (r.link as string) ?? null,
    note: (r.note as string) ?? null,
    status: r.status === "heard" ? "heard" : "queue",
    rating: n(r.rating),
    cover: (r.cover as string) ?? null,
    plays: n(r.plays),
    lfm_url: (r.lfm_url as string) ?? null,
    from_ai: r.from_ai === true,
    created_at: new Date(r.created_at as string).toISOString(),
    heard_at: r.heard_at ? new Date(r.heard_at as string).toISOString() : null,
  };
}

function vinylRow(r: Record<string, unknown>): Vinyl & { currency: string | null } {
  return {
    id: String(r.id),
    artist: String(r.artist),
    title: String(r.title),
    discogs_kind: r.discogs_kind === "master" ? "master" : r.discogs_kind === "release" ? "release" : null,
    discogs_id: n(r.discogs_id),
    release_id: n(r.release_id),
    format: (r.format as string) ?? null,
    year: n(r.year),
    cover: (r.cover as string) ?? null,
    link: (r.link as string) ?? null,
    note: (r.note as string) ?? null,
    max_price: n(r.max_price),
    lowest: n(r.lowest),
    prev_lowest: n(r.prev_lowest),
    for_sale: n(r.for_sale),
    currency: (r.currency as string) ?? null,
    checked_at: r.checked_at ? new Date(r.checked_at as string).toISOString() : null,
    check_error: (r.check_error as string) ?? null,
    got: r.got === true,
    got_price: n(r.got_price),
    got_at: r.got_at ? new Date(r.got_at as string).toISOString() : null,
    created_at: new Date(r.created_at as string).toISOString(),
  };
}

export async function prefsOf(userId: string) {
  const sql = await db();
  const [me] = await sql<{ music_prefs: unknown }[]>`select music_prefs from users where id = ${userId}`;
  return cleanMusicPrefs(me?.music_prefs);
}

/** A cover and a page for new albums on the list, from MusicBrainz (once per album, a few a visit). */
export async function fillAlbums(sql: Sql, userId: string, ids?: string[], max = 3) {
  const due = await sql<{ id: string; artist: string; title: string }[]>`
    select id, artist, title from music_albums
    where user_id = ${userId} and ${ids ? sql`id = any(${ids}::uuid[])` : sql`info_at is null`}
    order by created_at desc limit ${max}`;
  const until = Date.now() + 6000;
  for (const a of due) {
    if (Date.now() > until) break;
    try {
      const hit = await mbAlbum(a.artist, a.title);
      await sql`update music_albums set cover = coalesce(cover, ${hit?.cover ?? null}), lfm_url = ${hit?.url ?? null}, info_at = now() where id = ${a.id}`;
    } catch {
      // tried again on the next visit
    }
  }
}

/** Reads the cheapest copy for sale on Discogs and keeps the one before it. */
export async function checkVinyl(sql: Sql, id: string) {
  const [v] = await sql<{ release_id: number | null; lowest: string | null }[]>`select release_id, lowest from music_vinyl where id = ${id}`;
  if (!v?.release_id) return null;
  try {
    const s = await stats(v.release_id);
    const old = n(v.lowest);
    const lowest = s.forSale > 0 ? s.lowest : null;
    await sql`update music_vinyl set lowest = ${lowest}, currency = ${s.currency}, for_sale = ${s.forSale},
      prev_lowest = ${old != null && lowest !== old ? old : sql`prev_lowest`}, checked_at = now(), check_error = null where id = ${id}`;
    return { lowest, old, forSale: s.forSale };
  } catch (e) {
    await sql`update music_vinyl set checked_at = now(), check_error = ${(e as Error).message.slice(0, 160)} where id = ${id}`;
    return null;
  }
}

export async function loadMusic(userId: string) {
  const sql = await db();
  const prefs = await prefsOf(userId);
  await fillAlbums(sql, userId).catch(() => {});
  // A few wishlist prices a visit, each about twice a day (Discogs allows 25 requests a minute without a token).
  const stale = await sql<{ id: string }[]>`
    select id from music_vinyl where user_id = ${userId} and not got and release_id is not null
      and (checked_at is null or checked_at < now() - interval '12 hours') order by checked_at nulls first limit 3`;
  for (const v of stale) await checkVinyl(sql, v.id);
  const albums = (await sql`select * from music_albums where user_id = ${userId} order by created_at desc`).map(albumRow);
  const vinyl = (await sql`select * from music_vinyl where user_id = ${userId} order by got, created_at desc`).map(vinylRow);
  // How often each album was played, from ListenBrainz's daily statistics (null when not connected).
  let plays: Map<string, number> | null = null;
  if (prefs.listenbrainz) plays = await albumPlays(prefs.listenbrainz).catch(() => null);
  for (const a of albums) a.plays = plays ? playsOf(plays, a) : null;
  return { prefs, configured: configured(), albums, vinyl };
}

/** The Today card: what's playing or was last, plays this week, records under target and the next album. */
export async function musicCard(userId: string) {
  const sql = await db();
  const prefs = await prefsOf(userId);
  if (!prefs.card) return { show: false as const };
  const [next] = await sql`select * from music_albums where user_id = ${userId} and status = 'queue' order by created_at limit 1`;
  const under = (
    await sql`select * from music_vinyl where user_id = ${userId} and not got and lowest is not null and max_price is not null
      and lowest <= max_price and for_sale > 0 order by lowest limit 3`
  ).map(vinylRow);
  let last: { track: Track | null; week: number; weekCapped: boolean } | null = null;
  let error: string | null = null;
  if (prefs.listenbrainz) {
    try {
      const r = await recent(prefs.listenbrainz);
      last = { track: r.recent[0] ?? null, week: r.week, weekCapped: r.weekCapped };
    } catch (e) {
      error = (e as Error).message;
    }
  }
  if (!last?.track && !next && !under.length) return { show: false as const };
  return { show: true as const, last, error, next: next ? albumRow(next) : null, under };
}

/** AI album picks from what the user plays and rated, checked on MusicBrainz so none are made up. */
export async function aiPicks(userId: string) {
  if (!groqConfigured()) throw new Error("AI isn't set up on this site.");
  const sql = await db();
  const prefs = await prefsOf(userId);
  const albums = (await sql`select * from music_albums where user_id = ${userId} order by created_at desc limit 120`).map(albumRow);
  let mine: { artists: TopArtist[]; albums: TopAlbum[] } = { artists: [], albums: [] };
  if (prefs.listenbrainz) {
    try {
      // This month's statistics, or all time early in the month when there's little yet.
      let t = await tops(prefs.listenbrainz, "this_month");
      if (t.artists.length < 3) t = await tops(prefs.listenbrainz, "all_time");
      mine = { artists: t.artists, albums: t.albums };
    } catch {
      // picks from the lists alone
    }
  }
  const liked = albums.filter((a) => a.status === "heard" && (a.rating ?? 0) >= 4);
  const disliked = albums.filter((a) => a.status === "heard" && a.rating != null && a.rating <= 2);
  if (!mine.artists.length && !albums.length) throw new Error("Connect ListenBrainz or add a few albums first, so the picks have something to go on.");
  const line = (a: { artist: string; title?: string; name?: string }) => `${a.artist} - ${a.title ?? a.name}`;
  const reply = await groqChat(
    [
      {
        role: "system",
        content: `You recommend full albums to a student in Slovenia who wants to discover music. Return JSON only: {"picks":[{"artist":string,"title":string,"year":number,"why":string}]}
Rules:
- 6 real, released studio albums, each by a different artist. Use the exact official album title and artist name as they appear on MusicBrainz.
- Not an album already listed under "Already known".
- About half close to what they play most, the rest one step further (related scenes, influences, newer artists in the same vein).
- "why": one short sentence in English that names the artist or album from their listening it connects to.`,
      },
      {
        role: "user",
        content: [
          mine.artists.length ? `Most played artists lately: ${mine.artists.map((a) => a.name).join(", ")}` : "",
          mine.albums.length ? `Most played albums lately: ${mine.albums.slice(0, 8).map((a) => line(a)).join("; ")}` : "",
          liked.length ? `Rated 4-5 stars: ${liked.slice(0, 15).map(line).join("; ")}` : "",
          disliked.length ? `Didn't like: ${disliked.slice(0, 10).map(line).join("; ")}` : "",
          `Already known: ${[...albums.map(line), ...mine.albums.map(line)].slice(0, 80).join("; ") || "none"}`,
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
    { json: true, temperature: 0.8, maxTokens: 900 },
  );
  if (!reply) throw new Error("The AI didn't answer. Try again.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply);
  } catch {
    throw new Error("The AI's answer couldn't be read. Try again.");
  }
  const known = [...albums, ...mine.albums.map((a) => ({ artist: a.artist, title: a.name }))];
  const picks = cleanPicks(parsed, known);
  const plays = prefs.listenbrainz ? await albumPlays(prefs.listenbrainz).catch(() => null) : null;
  // Only albums MusicBrainz knows (the AI sometimes invents titles), not ones already played a few times.
  // MusicBrainz takes one request a second, so at most 6 checks and stop at 3 good ones.
  const out: { artist: string; title: string; year: number | null; why: string; cover: string | null; url: string | null; checked: boolean }[] = [];
  let reachable = true;
  for (const p of picks) {
    if (out.length >= 3) break;
    if (plays && playsOf(plays, p) >= 3) continue;
    try {
      const hit = await mbAlbum(p.artist, p.title);
      if (!hit) continue;
      const named = { artist: hit.artist || p.artist, title: hit.title };
      if (known.some((k) => sameAlbum(k, named)) || out.some((k) => sameAlbum(k, named))) continue;
      out.push({ ...p, ...named, year: hit.year ?? p.year, cover: hit.cover, url: hit.url, checked: true });
    } catch {
      reachable = false;
      break;
    }
  }
  // MusicBrainz down: the picks as they came, marked unchecked.
  if (!reachable && !out.length) return picks.slice(0, 3).map((p) => ({ ...p, cover: null, url: null, checked: false }));
  return out;
}

/** Cron: a few wishlist prices a run across users, each about once a day; push when one drops under target. */
export async function recheckVinyl(max = 4) {
  const sql = await db();
  const due = await sql<{ id: string; user_id: string; artist: string; title: string; max_price: string | null }[]>`
    select id, user_id, artist, title, max_price from music_vinyl
    where not got and release_id is not null and (checked_at is null or checked_at < now() - interval '20 hours')
    order by checked_at nulls first limit ${max}`;
  let alerts = 0;
  for (const v of due) {
    const r = await checkVinyl(sql, v.id);
    const target = n(v.max_price);
    if (r && vinylAlert({ lowest: r.lowest, prev: r.old, max: target })) {
      const key = `vinyl:${v.id}:${Math.round((r.lowest ?? 0) * 100)}`;
      const [fresh] = await sql`insert into sent_notifications (key) values (${key}) on conflict do nothing returning key`;
      if (!fresh) continue;
      const sent = await sendToUser(v.user_id, {
        title: `Vinyl under your price: ${v.artist} – ${v.title}`,
        body: `From ${eur(r.lowest!)} on Discogs (you'd pay ${eur(target!)}) · ${r.forSale} for sale`,
        url: "/#music/vinyl",
        tag: `vinyl-${v.id}`,
      });
      if (sent) alerts++;
      else await sql`delete from sent_notifications where key = ${key}`;
    }
  }
  return { checked: due.length, alerts };
}
