import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { groqChat, groqConfigured } from "@/lib/groq";
import { pushConfigured, sendToUser } from "@/lib/push";
import {
  buildStories,
  cleanPrefs,
  LEVELS,
  judge,
  parseFeed,
  skipLink,
  SOURCES,
  tidy,
  TOPICS,
  type NewsPrefs,
  type NewsRow,
  type SourceId,
  type Topic,
} from "@/lib/newsRules";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 osebni-os";
const FRESH_S = 10 * 60;
const MAX_BYTES = 3_000_000;

export type FeedStatus = Record<string, { ok: number; failed: number; items: number; error?: string }>;

/** Tests point every feed at one local server. */
const feedUrl = (u: string) => (process.env.NEWS_FEED_URL ? `${process.env.NEWS_FEED_URL}?u=${encodeURIComponent(u)}` : u);

async function fetchFeed(url: string): Promise<string> {
  const r = await fetch(feedUrl(url), {
    headers: { "User-Agent": UA, Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const buf = new Uint8Array(await r.arrayBuffer()).slice(0, MAX_BYTES);
  // Most feeds are UTF-8; a few Slovenian ones may still declare windows-1250.
  const head = new TextDecoder("latin1").decode(buf.slice(0, 200));
  const enc = head.match(/encoding=["']([\w-]+)["']/i)?.[1]?.toLowerCase() ?? "utf-8";
  try {
    return new TextDecoder(enc).decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}

/** Only one refresh at a time and at most one every `minS` seconds, across all server instances. */
async function claim(minS: number) {
  const sql = await db();
  const r = await sql`
    insert into news_meta (k, at) values ('refresh', now())
    on conflict (k) do update set at = now() where news_meta.at < now() - make_interval(secs => ${minS}::int)
    returning k`;
  return r.length > 0;
}

/** Reads every feed, stores new headlines with the rules' verdict, then lets the AI judge the new ones. */
export async function refreshNews(opts: { force?: boolean; ai?: boolean } = {}) {
  if (!(await claim(opts.force ? 60 : FRESH_S))) return { skipped: true as const };
  const sql = await db();
  const jobs = SOURCES.flatMap((s) => s.feeds.map((f) => ({ s, f })));
  const results = await Promise.allSettled(jobs.map((j) => fetchFeed(j.f)));
  const status: FeedStatus = {};
  const now = Date.now();
  const rows = new Map<string, Record<string, unknown>>();
  results.forEach((res, i) => {
    const { s } = jobs[i];
    const st = (status[s.id] ??= { ok: 0, failed: 0, items: 0 });
    if (res.status === "rejected") {
      st.failed++;
      st.error = String((res.reason as Error)?.message ?? res.reason).slice(0, 120);
      return;
    }
    st.ok++;
    for (const raw of parseFeed(res.value)) {
      const it = tidy(s.id, raw);
      if (skipLink(s.id, it.link)) continue;
      const published = Math.min(it.published ?? now, now);
      if (published < now - 3 * 86400e3) continue;
      const id = createHash("sha1").update(it.link).digest("hex").slice(0, 24);
      if (rows.has(id)) continue;
      const j = judge(s.id, it.title, it.summary, jobs[i].f);
      st.items++;
      rows.set(id, {
        id,
        source: s.id,
        title: it.title,
        summary: it.summary,
        link: it.link,
        published_at: new Date(published),
        topic: j.topic,
        region: j.region,
        level: j.level,
        soft: j.soft,
        reasons: sql.json(j.reasons),
      });
    }
  });
  let added = 0;
  const all = [...rows.values()];
  for (let i = 0; i < all.length; i += 400) {
    const r = await sql`insert into news_items ${sql(all.slice(i, i + 400), "id", "source", "title", "summary", "link", "published_at", "topic", "region", "level", "soft", "reasons")} on conflict (id) do nothing returning id`;
    added += r.length;
  }
  await sql`delete from news_items where published_at < now() - interval '4 days'`;
  await sql`update news_meta set info = ${sql.json(status)} where k = 'refresh'`;
  const judged = opts.ai === false ? 0 : await classifyNews();
  return { added, judged, status };
}

const TOPIC_IDS = new Set<string>(TOPICS.map((t) => t.id));
let newsModelFails = false;

const AI_SYSTEM = `You rate news headlines for a reader in Slovenia (EU) who wants only news that matters, no gossip. Headlines may be in Slovenian.
For each item give:
- level 1-5: 5 = historic or breaking, affects millions (a war starts, a deadly disaster, a market crash, a pandemic); 4 = major (central bank decision, national election result, deadly accident, major law or EU decision, big company collapse); 3 = notable, worth knowing (policy, economy, big tech or science news); 2 = routine news of the day; 1 = minor (local incidents, sport results, features).
- topic: one of war, politics, economy, tech, climate, health, sport, other.
- gossip: true for celebrities, royals, lifestyle, shopping deals, product reviews, entertainment, horoscopes, fluff.
- why: at most 8 words in English on why it matters (empty for levels 1-2).
The same news counts one level higher when it is about Slovenia or its neighbours. Be strict: most items are 1-3, level 5 is rare.
Answer only JSON: {"items":[{"i":0,"level":3,"topic":"economy","gossip":false,"why":"..."}]}`;

type AiItem = { i: number; level: number; topic: string; gossip: boolean; why: string };

async function aiJudge(batch: { title: string; summary: string; source: string }[]): Promise<AiItem[] | null> {
  const name = (id: string) => SOURCES.find((s) => s.id === id)?.name ?? id;
  const list = batch.map((b, i) => `${i}. [${name(b.source)}] ${b.title}${b.summary ? ` — ${b.summary.slice(0, 180)}` : ""}`).join("\n");
  const messages = [
    { role: "system" as const, content: AI_SYSTEM },
    { role: "user" as const, content: list },
  ];
  const opts = { json: true, temperature: 0.1, maxTokens: 3000, timeoutMs: 25_000 };
  const model = process.env.GROQ_NEWS_MODEL || "openai/gpt-oss-20b";
  let text = newsModelFails ? null : await groqChat(messages, { ...opts, model });
  if (!text) {
    // The small model may be gone or busy: the briefing's model does the job too.
    text = await groqChat(messages, opts);
    if (text) newsModelFails = true;
  }
  if (!text) return null;
  try {
    const j = JSON.parse(text);
    const items = Array.isArray(j) ? j : Array.isArray(j?.items) ? j.items : null;
    if (!items) return null;
    return items
      .filter((x: unknown) => x && typeof x === "object")
      .map((x: Record<string, unknown>) => ({
        i: Number(x.i),
        level: Math.round(Number(x.level)),
        topic: String(x.topic ?? ""),
        gossip: x.gossip === true,
        why: typeof x.why === "string" ? x.why.trim().slice(0, 80) : "",
      }))
      .filter((x: AiItem) => Number.isInteger(x.i) && x.i >= 0 && x.i < batch.length);
  } catch {
    return null;
  }
}

/** The AI's level for new headlines, the likeliest important ones first, at most `max` per run. */
export async function classifyNews(max = 40) {
  if (!groqConfigured()) return 0;
  const sql = await db();
  const items = await sql<{ id: string; title: string; summary: string; source: string }[]>`
    select id, title, summary, source from news_items
    where not ai_done and not soft and published_at > now() - interval '2 days'
    order by level desc, published_at desc limit ${max}`;
  let done = 0;
  for (let i = 0; i < items.length; i += 20) {
    const batch = items.slice(i, i + 20);
    const out = await aiJudge(batch);
    if (!out) break;
    const byI = new Map(out.map((o) => [o.i, o]));
    await Promise.all(
      batch.map((b, k) => {
        const o = byI.get(k);
        const ok = o && o.level >= 1 && o.level <= 5;
        return sql`update news_items set
          ai_level = ${ok ? o.level : null},
          ai_topic = ${ok && TOPIC_IDS.has(o.topic) ? o.topic : null},
          ai_soft = ${ok ? o.gossip : null},
          ai_why = ${ok && o.why ? o.why : null},
          ai_done = true
          where id = ${b.id}`;
      }),
    );
    done += batch.length;
  }
  return done;
}

export async function newsRows(hours = 72): Promise<NewsRow[]> {
  const sql = await db();
  const rows = await sql<
    {
      id: string;
      source: SourceId;
      title: string;
      summary: string;
      link: string;
      published_at: Date;
      created_at: Date;
      topic: Topic;
      region: NewsRow["region"];
      level: number;
      soft: boolean;
      reasons: string[];
      ai_level: number | null;
      ai_topic: Topic | null;
      ai_soft: boolean | null;
      ai_why: string | null;
    }[]
  >`select id, source, title, summary, link, published_at, created_at, topic, region, level, soft, reasons, ai_level, ai_topic, ai_soft, ai_why
    from news_items where published_at > now() - make_interval(hours => ${hours}::int) order by published_at desc limit 1200`;
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    title: r.title,
    summary: r.summary,
    link: r.link,
    published: new Date(r.published_at).getTime(),
    seen: new Date(r.created_at).getTime(),
    topic: r.topic,
    region: r.region,
    level: r.level,
    soft: r.soft,
    reasons: Array.isArray(r.reasons) ? r.reasons : [],
    aiLevel: r.ai_level,
    aiTopic: r.ai_topic,
    aiSoft: r.ai_soft,
    aiWhy: r.ai_why,
  }));
}

export async function newsMeta() {
  const sql = await db();
  const [m] = await sql<{ at: Date; info: FeedStatus | null }[]>`select at, info from news_meta where k = 'refresh'`;
  const [c] = await sql<{ n: number }[]>`select count(*)::int as n from news_items`;
  return { updatedAt: m ? new Date(m.at).toISOString() : null, status: m?.info ?? null, count: c?.n ?? 0 };
}

export async function stories(prefs: NewsPrefs) {
  return buildStories(await newsRows(), prefs);
}

/**
 * Phone alerts for readers who asked for them: a story at their alert level or above, first seen in the
 * last 45 minutes, at most two a run. Every outlet's copy of the story is marked, so it comes only once.
 */
export async function newsAlerts() {
  if (!pushConfigured()) return 0;
  const sql = await db();
  const users = await sql<{ id: string; news_prefs: unknown }[]>`
    select u.id, u.news_prefs from users u
    where u.news_prefs->>'alert' in ('4', '5') and exists (select 1 from push_subscriptions p where p.user_id = u.id)`;
  if (!users.length) return 0;
  const rows = await newsRows(12);
  const now = Date.now();
  const judged = !groqConfigured();
  let sent = 0;
  for (const u of users) {
    const prefs = cleanPrefs(u.news_prefs);
    const picks = buildStories(rows, prefs)
      .filter((s) => s.level >= prefs.alert && (s.ai || judged) && s.seen > now - 45 * 60e3 && s.published > now - 6 * 3600e3)
      .sort((a, b) => b.level - a.level || b.published - a.published)
      .slice(0, 2);
    for (const s of picks) {
      const keys = [s.id, ...s.also.map((a) => a.id)].map((id) => `news:${u.id}:${id}`);
      const [done] = await sql`select 1 from sent_notifications where key = any(${keys})`;
      if (done) continue;
      await sql`insert into sent_notifications ${sql(keys.map((key) => ({ key })))} on conflict do nothing`;
      const name = LEVELS.find((l) => l.level === s.level)?.name ?? `Level ${s.level}`;
      const src = SOURCES.find((x) => x.id === s.source)?.name ?? s.source;
      const ok = await sendToUser(u.id, { title: `${name} · ${src}`, body: s.title, url: "/#news", tag: `news-${s.id}` });
      if (ok) sent++;
      else await sql`delete from sent_notifications where key = any(${keys})`;
    }
  }
  return sent;
}

export type SavedStory = {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: SourceId;
  published: number;
  topic: Topic;
  region: string;
  level: number;
  savedAt: number;
};

export const SAVED_MAX = 200;

/** Stories the reader saved for later, newest saved first. */
export async function loadSaved(userId: string): Promise<SavedStory[]> {
  const sql = await db();
  const rows = await sql<
    { id: string; title: string; summary: string; link: string; source: SourceId; published_at: Date; topic: Topic; region: string; level: number; saved_at: Date }[]
  >`select id, title, summary, link, source, published_at, topic, region, level, saved_at
    from news_saved where user_id = ${userId} order by saved_at desc limit ${SAVED_MAX}`;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    summary: r.summary,
    link: r.link,
    source: r.source,
    published: new Date(r.published_at).getTime(),
    topic: r.topic,
    region: r.region,
    level: r.level,
    savedAt: new Date(r.saved_at).getTime(),
  }));
}

/**
 * Keep a copy of a story the reader sees now (headlines are pruned after 4 days). The id may be any
 * outlet's copy of it. Returns false when the story is no longer in the feed, "full" at the limit.
 */
export async function saveStory(userId: string, prefs: NewsPrefs, id: string): Promise<boolean | "full"> {
  const s = (await stories(prefs)).find((x) => x.id === id || x.also.some((a) => a.id === id));
  if (!s) return false;
  const sql = await db();
  const [c] = await sql<{ n: number }[]>`select count(*)::int as n from news_saved where user_id = ${userId}`;
  if ((c?.n ?? 0) >= SAVED_MAX) return "full";
  await sql`insert into news_saved ${sql({
    user_id: userId,
    id: s.id,
    title: s.title,
    summary: s.summary.slice(0, 600),
    link: s.link,
    source: s.source,
    published_at: new Date(s.published),
    topic: s.topic,
    region: s.region,
    level: s.level,
  })} on conflict (user_id, id) do nothing`;
  return true;
}

/** Forget a saved story; any outlet's id of the same story works while it is still in the feed. */
export async function unsaveStory(userId: string, prefs: NewsPrefs, id: string) {
  const s = (await stories(prefs)).find((x) => x.id === id || x.also.some((a) => a.id === id));
  const ids = s ? [s.id, ...s.also.map((a) => a.id)] : [id];
  const sql = await db();
  await sql`delete from news_saved where user_id = ${userId} and id = any(${ids})`;
}
