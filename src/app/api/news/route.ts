import { after } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { body } from "@/lib/http";
import { groqConfigured } from "@/lib/groq";
import { classifyNews, newsMeta, refreshNews, stories } from "@/lib/news";
import { cleanPrefs, LEVELS, SOURCES, TOPICS, REGIONS } from "@/lib/newsRules";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function prefsOf(userId: string) {
  const sql = await db();
  const [u] = await sql<
    { news_prefs: unknown }[]
  >`select news_prefs from users where id = ${userId}`;
  return cleanPrefs(u?.news_prefs);
}

async function aiPending() {
  if (!groqConfigured()) return 0;
  const sql = await db();
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from news_items where not ai_done and not soft and published_at > now() - interval '2 days'`;
  return r?.n ?? 0;
}

async function view(userId: string) {
  const prefs = await prefsOf(userId);
  const [list, meta, pending] = await Promise.all([
    stories(prefs),
    newsMeta(),
    aiPending(),
  ]);
  list.sort((a, b) => b.level - a.level || b.published - a.published);
  return {
    stories: list.slice(0, 500),
    prefs,
    updatedAt: meta.updatedAt,
    status: meta.status,
    aiPending: Math.min(pending, 40),
    ai: groqConfigured(),
    sources: SOURCES.map(({ id, name, note }) => ({ id, name, note })),
    topics: TOPICS,
    regions: REGIONS,
    levels: LEVELS,
  };
}

/**
 * Headlines for the reader. The feeds are read at most every 10 minutes: the first visit waits for them,
 * later ones get what is stored and the refresh runs after the answer. ?refresh=1 reads them now.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const meta = await newsMeta();
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  const stale =
    !meta.updatedAt || Date.now() - Date.parse(meta.updatedAt) > 10 * 60e3;
  if (force || meta.count === 0) {
    await refreshNews({ force, ai: false }).catch(() => null);
    after(() => classifyNews().catch(() => 0));
  } else if (stale) {
    after(() => refreshNews().catch(() => null));
  }
  return Response.json(await view(u.id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

/** Save the reader's news settings. */
export async function PUT(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const prefs = cleanPrefs(await body(req));
  const sql = await db();
  await sql`update users set news_prefs = ${sql.json(prefs)} where id = ${u.id}`;
  return Response.json(await view(u.id));
}
