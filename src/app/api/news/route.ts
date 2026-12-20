import { after } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { body } from "@/lib/http";
import { groqConfigured } from "@/lib/groq";
import { classifyNews, loadSaved, newsMeta, refreshNews, stories } from "@/lib/news";
import { getQuote } from "@/lib/markets";
import {
  cleanPrefs,
  LEVELS,
  MOVERS,
  SOURCES,
  TOPICS,
  REGIONS,
  type Story,
} from "@/lib/newsRules";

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

/** Today's move of the symbols the recent important stories may move; a slow market answer is skipped. */
async function moves(list: Story[]) {
  const since = Date.now() - 72 * 3600e3;
  const symbols = [
    ...new Set(
      list.filter((s) => s.published > since).flatMap((s) => s.movers),
    ),
  ].slice(0, 12);
  const out: Record<string, { label: string; pct: number | null }> = {};
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 4000));
  await Promise.all(
    symbols.map(async (sym) => {
      const q = await Promise.race([
        getQuote(sym, "1d").catch(() => null),
        timeout,
      ]);
      out[sym] = {
        label: MOVERS.find((m) => m.symbol === sym)?.label ?? sym,
        pct: q ? Math.round(q.change * 1000) / 10 : null,
      };
    }),
  );
  return out;
}

async function view(userId: string) {
  const prefs = await prefsOf(userId);
  const [list, meta, pending, saved] = await Promise.all([
    stories(prefs),
    newsMeta(),
    aiPending(),
    loadSaved(userId),
  ]);
  list.sort((a, b) => b.level - a.level || b.published - a.published);
  const top = list.slice(0, 500);
  return {
    stories: top,
    moves: await moves(top),
    saved,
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
  // ?top=1: only the major stories of the last 12 hours (level 4+, or ?min=3), for the news tape.
  const q = new URL(req.url).searchParams;
  if (q.get("top") === "1") {
    const since = Date.now() - 12 * 3600e3;
    const min = Math.min(5, Math.max(3, Number(q.get("min")) || 4));
    const top = (await stories(await prefsOf(u.id)))
      .filter((s) => s.level >= min && s.published > since)
      .sort((a, b) => b.level - a.level || b.published - a.published)
      .slice(0, min >= 4 ? 5 : 12)
      .map((s) => ({
        id: s.id,
        title: s.title,
        level: s.level,
        source: SOURCES.find((x) => x.id === s.source)?.name ?? s.source,
      }));
    return Response.json(
      { top },
      { headers: { "Cache-Control": "private, no-store" } },
    );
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
