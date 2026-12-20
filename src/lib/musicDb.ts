import { db } from "./db";
import { groqChat, groqConfigured } from "./groq";
import { sendToUser } from "./push";
import {
  cleanPicks,
  eur,
  lastfmError,
  parseAlbumInfo,
  parseDiscogsMaster,
  parseDiscogsRelease,
  parseDiscogsSearch,
  parseDiscogsStats,
  parseRecent,
  parseTopAlbums,
  parseTopArtists,
  parseTopTracks,
  sameAlbum,
  vinylAlert,
  type Album,
  type DiscogsItem,
  type Period,
  type TopAlbum,
  type TopArtist,
  type TopTrack,
  type Track,
  type Vinyl,
} from "./music";

type Sql = Awaited<ReturnType<typeof db>>;

export type MusicPrefs = { lastfm: string | null; card: boolean };
export const LASTFM_USER = /^[A-Za-z][A-Za-z0-9_-]{1,30}$/;
export const LIMITS = { albums: 300, vinyl: 150 };

export function cleanMusicPrefs(v: unknown): MusicPrefs {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const name = typeof o.lastfm === "string" ? o.lastfm.trim() : "";
  return { lastfm: LASTFM_USER.test(name) ? name : null, card: o.card !== false };
}

export const configured = () => ({
  lastfm: Boolean(process.env.LASTFM_API_KEY),
  discogsSearch: Boolean(process.env.DISCOGS_TOKEN),
  ai: groqConfigured(),
});

// ---------------------------------------------------------------- Last.fm

const LASTFM = () => process.env.LASTFM_URL || "https://ws.audioscrobbler.com/2.0/";

async function lastfm(method: string, params: Record<string, string | number>, timeoutMs = 8000): Promise<unknown> {
  const key = process.env.LASTFM_API_KEY;
  if (!key) throw new Error("Last.fm isn't set up on this site.");
  const q = new URLSearchParams({ method, api_key: key, format: "json" });
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  let r: Response;
  try {
    r = await fetch(`${LASTFM()}?${q}`, {
      headers: { "User-Agent": "osebni-os/1.0 (personal dashboard)", Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    throw new Error("Last.fm didn't answer. Try again later.");
  }
  const j = await r.json().catch(() => null);
  const err = lastfmError(j);
  if (err) throw new Error(err);
  if (!r.ok || !j) throw new Error(`Last.fm answered HTTP ${r.status}.`);
  return j;
}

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

export type Listening = {
  user: string;
  period: Period;
  recent: Track[];
  week: number;
  today: number;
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

/** Recent plays, counts for this week and today, and the top artists, albums and songs of a period. */
export function listening(user: string, period: Period): Promise<Listening> {
  return cached(`listen|${user.toLowerCase()}|${period}`, 60_000, async () => {
    const now = Math.floor(Date.now() / 1000);
    const [recent, week, today, artists, albums, tracks] = await Promise.all([
      lastfm("user.getrecenttracks", { user, limit: 12 }),
      lastfm("user.getrecenttracks", { user, limit: 1, from: now - 7 * 86400 }),
      lastfm("user.getrecenttracks", { user, limit: 1, from: localMidnight() }),
      lastfm("user.gettopartists", { user, period, limit: 10 }),
      lastfm("user.gettopalbums", { user, period, limit: 12 }),
      lastfm("user.gettoptracks", { user, period, limit: 10 }),
    ]);
    return {
      user,
      period,
      recent: parseRecent(recent).tracks.slice(0, 12),
      week: parseRecent(week).total,
      today: parseRecent(today).total,
      artists: parseTopArtists(artists),
      albums: parseTopAlbums(albums),
      tracks: parseTopTracks(tracks),
    };
  });
}

/** Just the last play (or what's on now), for the Today card. */
export function lastPlayed(user: string): Promise<{ track: Track | null; week: number }> {
  return cached(`last|${user.toLowerCase()}`, 60_000, async () => {
    const now = Math.floor(Date.now() / 1000);
    const [recent, week] = await Promise.all([
      lastfm("user.getrecenttracks", { user, limit: 1 }),
      lastfm("user.getrecenttracks", { user, limit: 1, from: now - 7 * 86400 }),
    ]);
    return { track: parseRecent(recent).tracks[0] ?? null, week: parseRecent(week).total };
  });
}

/** Checks a username before it is saved: it exists and its plays can be read (not hidden). */
export async function checkLastfmUser(user: string) {
  await lastfm("user.getrecenttracks", { user, limit: 1 }, 6000);
}

async function albumInfo(artist: string, title: string, user: string | null) {
  const j = await lastfm("album.getinfo", { artist, album: title, autocorrect: 1, ...(user ? { username: user } : {}) }, 6000);
  return parseAlbumInfo(j);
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

/** Covers and play counts for albums on the list, from Last.fm, refreshed about twice a day. */
export async function fillAlbums(sql: Sql, userId: string, prefs: MusicPrefs, ids?: string[], max = 8) {
  if (!process.env.LASTFM_API_KEY) return;
  const due = await sql<{ id: string; artist: string; title: string }[]>`
    select id, artist, title from music_albums
    where user_id = ${userId} and (${ids ? sql`id = any(${ids}::uuid[])` : sql`(info_at is null or info_at < now() - interval '12 hours')`})
    order by info_at nulls first, created_at desc limit ${max}`;
  const until = Date.now() + 7000;
  for (let i = 0; i < due.length && Date.now() < until; i += 4) {
    await Promise.all(
      due.slice(i, i + 4).map(async (a) => {
        try {
          const info = await albumInfo(a.artist, a.title, prefs.lastfm);
          await sql`update music_albums set cover = coalesce(${info?.cover ?? null}, cover), lfm_url = ${info?.url ?? null},
            plays = ${info?.plays ?? null}, info_at = now() where id = ${a.id}`;
        } catch {
          await sql`update music_albums set info_at = now() where id = ${a.id}`;
        }
      }),
    );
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
  if (prefs.lastfm) await fillAlbums(sql, userId, prefs).catch(() => {});
  // A few wishlist prices a visit, each about twice a day (Discogs allows 25 requests a minute without a token).
  const stale = await sql<{ id: string }[]>`
    select id from music_vinyl where user_id = ${userId} and not got and release_id is not null
      and (checked_at is null or checked_at < now() - interval '12 hours') order by checked_at nulls first limit 3`;
  for (const v of stale) await checkVinyl(sql, v.id);
  const albums = (await sql`select * from music_albums where user_id = ${userId} order by created_at desc`).map(albumRow);
  const vinyl = (await sql`select * from music_vinyl where user_id = ${userId} order by got, created_at desc`).map(vinylRow);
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
  let last: { track: Track | null; week: number } | null = null;
  let error: string | null = null;
  if (prefs.lastfm && process.env.LASTFM_API_KEY) {
    try {
      last = await lastPlayed(prefs.lastfm);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  if (!last?.track && !next && !under.length) return { show: false as const };
  return { show: true as const, last, error, next: next ? albumRow(next) : null, under };
}

/** AI album picks from what the user plays and rated, checked against Last.fm so none are made up. */
export async function aiPicks(userId: string) {
  if (!groqConfigured()) throw new Error("AI isn't set up on this site.");
  const sql = await db();
  const prefs = await prefsOf(userId);
  const albums = (await sql`select * from music_albums where user_id = ${userId} order by created_at desc limit 120`).map(albumRow);
  let tops: { artists: TopArtist[]; albums: TopAlbum[] } = { artists: [], albums: [] };
  if (prefs.lastfm && process.env.LASTFM_API_KEY) {
    try {
      const l = await listening(prefs.lastfm, "1month");
      tops = { artists: l.artists, albums: l.albums };
    } catch {
      // picks from the lists alone
    }
  }
  const liked = albums.filter((a) => a.status === "heard" && (a.rating ?? 0) >= 4);
  const disliked = albums.filter((a) => a.status === "heard" && a.rating != null && a.rating <= 2);
  if (!tops.artists.length && !albums.length) throw new Error("Connect Last.fm or add a few albums first, so the picks have something to go on.");
  const line = (a: { artist: string; title?: string; name?: string }) => `${a.artist} - ${a.title ?? a.name}`;
  const reply = await groqChat(
    [
      {
        role: "system",
        content: `You recommend full albums to a student in Slovenia who wants to discover music. Return JSON only: {"picks":[{"artist":string,"title":string,"year":number,"why":string}]}
Rules:
- 6 real, released studio albums, each by a different artist. Use the exact official album title and artist name as they appear on Last.fm or Discogs.
- Not an album already listed under "Already known".
- About half close to what they play most, the rest one step further (related scenes, influences, newer artists in the same vein).
- "why": one short sentence in English that names the artist or album from their listening it connects to.`,
      },
      {
        role: "user",
        content: [
          tops.artists.length ? `Most played artists this month: ${tops.artists.map((a) => a.name).join(", ")}` : "",
          tops.albums.length ? `Most played albums this month: ${tops.albums.slice(0, 8).map((a) => line(a)).join("; ")}` : "",
          liked.length ? `Rated 4-5 stars: ${liked.slice(0, 15).map(line).join("; ")}` : "",
          disliked.length ? `Didn't like: ${disliked.slice(0, 10).map(line).join("; ")}` : "",
          `Already known: ${[...albums.map(line), ...tops.albums.map(line)].slice(0, 80).join("; ") || "none"}`,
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
  const known = [...albums, ...tops.albums.map((a) => ({ artist: a.artist, title: a.name }))];
  const picks = cleanPicks(parsed, known);
  if (!process.env.LASTFM_API_KEY) return picks.slice(0, 3).map((p) => ({ ...p, cover: null, url: null, checked: false }));
  // Only albums Last.fm knows (the AI sometimes invents titles), and not ones already played a lot.
  const checked = await Promise.all(
    picks.map(async (p) => {
      try {
        const info = await albumInfo(p.artist, p.title, prefs.lastfm);
        if (!info || !info.cover || (info.plays ?? 0) >= 3) return null;
        const named = { artist: info.artist || p.artist, title: info.title || p.title };
        if (known.some((k) => sameAlbum(k, named))) return null;
        return { ...p, ...named, cover: info.cover, url: info.url, checked: true };
      } catch {
        return null;
      }
    }),
  );
  return checked.filter((x) => x !== null).slice(0, 3);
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
