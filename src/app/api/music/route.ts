import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { bad, body, str, UUID_RE } from "@/lib/http";
import { normalizeCalendarUrl } from "@/lib/safeFetch";
import { isPeriod, parseDiscogsUrl, splitArtistTitle, type DiscogsItem } from "@/lib/music";
import {
  aiPicks,
  checkLastfmUser,
  checkVinyl,
  cleanMusicPrefs,
  discogsLookup,
  discogsSearch,
  fillAlbums,
  LIMITS,
  listening,
  loadMusic,
  musicCard,
  prefsOf,
} from "@/lib/musicDb";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const link = (v: unknown): string | null | undefined => {
  const s = str(v, 1000);
  if (!s) return null;
  const u = normalizeCalendarUrl(s);
  return u ? u.toString() : undefined;
};
const price = (v: unknown): number | null | undefined => {
  if (v === null || v === "" || v === undefined) return null;
  const x = Number(String(v).replace(",", "."));
  return Number.isFinite(x) && x >= 0 && x <= 100000 ? Math.round(x * 100) / 100 : undefined;
};

/** Checks an album's fields; only those in the body when updating. */
function albumFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  if (!partial && !str(b.artist) && !str(b.title) && str(b.text)) {
    const split = splitArtistTitle(str(b.text, 400));
    if (!split) return 'Write it as "Artist - Album".';
    b = { ...b, ...split };
  }
  for (const k of ["artist", "title"] as const) {
    if (partial && !(k in b)) continue;
    const v = str(b[k], 200);
    if (!v) return k === "artist" ? "Who is the artist?" : "What's the album called?";
    out[k] = v;
  }
  if ("link" in b) {
    const v = link(b.link);
    if (v === undefined) return "The link must start with https://.";
    out.link = v;
  }
  if ("note" in b) out.note = str(b.note, 400) || null;
  if ("status" in b) {
    if (b.status !== "queue" && b.status !== "heard") return "Unknown status.";
    out.status = b.status;
    out.heard_at = b.status === "heard" ? new Date() : null;
  }
  if ("rating" in b) {
    const v = b.rating === null || b.rating === "" ? null : Number(b.rating);
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 5)) return "A rating is 1 to 5.";
    out.rating = v;
  }
  if ("cover" in b) out.cover = typeof b.cover === "string" && /^https:\/\/[^\s"'<>]+$/i.test(b.cover) ? b.cover.slice(0, 600) : null;
  if ("from_ai" in b) out.from_ai = b.from_ai === true;
  return out;
}

/** Checks a record's fields; only those in the body when updating. */
function vinylFields(b: Record<string, unknown>, partial: boolean): Record<string, unknown> | string {
  const out: Record<string, unknown> = {};
  for (const k of ["artist", "title"] as const) {
    if (partial && !(k in b)) continue;
    const v = str(b[k], 200);
    if (!v) return k === "artist" ? "Who is the artist?" : "What's the record called?";
    out[k] = v;
  }
  if ("link" in b) {
    const v = link(b.link);
    if (v === undefined) return "The link must start with https://.";
    out.link = v;
  }
  if ("note" in b) out.note = str(b.note, 400) || null;
  if ("format" in b) out.format = str(b.format, 120) || null;
  for (const k of ["max_price", "got_price"] as const) {
    if (!(k in b)) continue;
    const v = price(b[k]);
    if (v === undefined) return "Check the price.";
    out[k] = v;
  }
  if ("got" in b) {
    out.got = b.got === true;
    out.got_at = b.got === true ? new Date() : null;
  }
  return out;
}

/** The Discogs fields of a looked-up record, to store with it. */
const fromDiscogs = (d: DiscogsItem) => ({
  discogs_kind: d.kind,
  discogs_id: d.id,
  release_id: d.kind === "release" ? d.id : d.mainRelease,
  format: d.format,
  year: d.year,
  cover: d.cover,
  link: d.url,
});

/**
 * Lists and settings; ?listen=7day|1month|12month|overall for Last.fm; ?card=1 for Today;
 * ?discogs=<link> to look a record up; ?search=<text> to search Discogs (needs a token on the site).
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  if (q.get("card") === "1") return Response.json(await musicCard(u.id));
  const period = q.get("listen");
  if (period !== null) {
    if (!isPeriod(period)) return bad("Unknown period.");
    const prefs = await prefsOf(u.id);
    if (!prefs.lastfm) return bad("Add your Last.fm username first.");
    try {
      return Response.json(await listening(prefs.lastfm, period));
    } catch (e) {
      return bad((e as Error).message, 502);
    }
  }
  const dlink = q.get("discogs");
  if (dlink !== null) {
    const ref = parseDiscogsUrl(dlink);
    if (!ref) return bad("That isn't a Discogs release or master link.");
    try {
      return Response.json({ item: await discogsLookup(ref) });
    } catch (e) {
      return bad((e as Error).message, 502);
    }
  }
  const search = q.get("search");
  if (search !== null) {
    const text = search.trim().slice(0, 120);
    if (text.length < 2) return bad("Type an artist or a title.");
    try {
      return Response.json({ results: await discogsSearch(text) });
    } catch (e) {
      return bad((e as Error).message, 502);
    }
  }
  return Response.json(await loadMusic(u.id));
}

/**
 * { type: "album", artist, title | text: "Artist - Album", link?, note? } ·
 * { type: "vinyl", artist?, title?, link? (a Discogs link fills the rest), max_price?, note? } ·
 * { type: "check", id } (read a record's price now) · { type: "picks" } (AI album picks).
 */
export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  if (b.type === "picks") {
    try {
      return Response.json({ picks: await aiPicks(u.id) });
    } catch (e) {
      return bad((e as Error).message, 502);
    }
  }
  if (b.type === "album") {
    const f = albumFields(b, false);
    if (typeof f === "string") return bad(f);
    const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from music_albums where user_id = ${u.id}`;
    if (count >= LIMITS.albums) return bad(`The list is full (${LIMITS.albums} albums). Remove a few first.`);
    const [dup] = await sql`select id from music_albums where user_id = ${u.id} and lower(artist) = lower(${f.artist as string})
      and lower(title) = lower(${f.title as string})`;
    if (dup) return bad("That album is already on your list.");
    const [row] = await sql<{ id: string }[]>`insert into music_albums ${sql({ ...f, user_id: u.id })} returning id`;
    const prefs = await prefsOf(u.id);
    await fillAlbums(sql, u.id, prefs, [row.id], 1).catch(() => {});
    return Response.json(await loadMusic(u.id));
  }
  if (b.type === "vinyl") {
    const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from music_vinyl where user_id = ${u.id}`;
    if (count >= LIMITS.vinyl) return bad(`The wishlist is full (${LIMITS.vinyl} records). Remove a few first.`);
    const ref = typeof b.link === "string" ? parseDiscogsUrl(b.link) : null;
    let extra: Record<string, unknown> = {};
    let input = b;
    if (ref) {
      try {
        const d = await discogsLookup(ref);
        extra = fromDiscogs(d);
        input = { ...b, artist: str(b.artist) || d.artist, title: str(b.title) || d.title, link: d.url };
      } catch (e) {
        return bad((e as Error).message, 502);
      }
    }
    const f = vinylFields(input, false);
    if (typeof f === "string") return bad(f);
    const [row] = await sql<{ id: string }[]>`insert into music_vinyl ${sql({ ...f, ...extra, user_id: u.id })} returning id`;
    await checkVinyl(sql, row.id);
    return Response.json(await loadMusic(u.id));
  }
  if (b.type === "check") {
    const id = str(b.id, 40);
    if (!UUID_RE.test(id)) return bad("Unknown record.");
    const [v] = await sql`select id from music_vinyl where id = ${id} and user_id = ${u.id}`;
    if (!v) return bad("Unknown record.", 404);
    await checkVinyl(sql, id);
    return Response.json(await loadMusic(u.id));
  }
  return bad("Unknown type.");
}

/** { type: "album" | "vinyl", id, ...fields }. */
export async function PATCH(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const id = str(b.id, 40);
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  if (b.type === "album") {
    const f = albumFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update music_albums set ${sql(f)} where id = ${id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown album.", 404);
    if ("artist" in f || "title" in f) {
      await sql`update music_albums set info_at = null, plays = null where id = ${id}`;
      await fillAlbums(sql, u.id, await prefsOf(u.id), [id], 1).catch(() => {});
    }
    return Response.json(await loadMusic(u.id));
  }
  if (b.type === "vinyl") {
    const f = vinylFields(b, true);
    if (typeof f === "string") return bad(f);
    if (!Object.keys(f).length) return bad("Nothing to change.");
    const r = await sql`update music_vinyl set ${sql(f)} where id = ${id} and user_id = ${u.id} returning id`;
    if (!r.length) return bad("Unknown record.", 404);
    return Response.json(await loadMusic(u.id));
  }
  return bad("Unknown type.");
}

/** ?type=album|vinyl&id=… */
export async function DELETE(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!UUID_RE.test(id)) return bad("Unknown item.");
  const sql = await db();
  if (q.get("type") === "album") await sql`delete from music_albums where id = ${id} and user_id = ${u.id}`;
  else if (q.get("type") === "vinyl") await sql`delete from music_vinyl where id = ${id} and user_id = ${u.id}`;
  else return bad("Unknown type.");
  return Response.json(await loadMusic(u.id));
}

/** { lastfm?: username | "", card?: boolean } — a username is checked with Last.fm first. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = await body(req);
  const sql = await db();
  const prefs = await prefsOf(u.id);
  if ("lastfm" in b) {
    const name = str(b.lastfm, 40);
    if (name) {
      if (!cleanMusicPrefs({ lastfm: name }).lastfm) return bad("That doesn't look like a Last.fm username.");
      try {
        await checkLastfmUser(name);
      } catch (e) {
        return bad((e as Error).message, 400);
      }
    }
    prefs.lastfm = name || null;
    await sql`update music_albums set info_at = null where user_id = ${u.id}`;
  }
  if ("card" in b) prefs.card = b.card !== false;
  await sql`update users set music_prefs = ${sql.json(prefs)} where id = ${u.id}`;
  return Response.json(await loadMusic(u.id));
}
