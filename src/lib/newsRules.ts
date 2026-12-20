/**
 * News without a server: parsing RSS/Atom feeds and judging a headline by rules (topic, region, level 1–5,
 * soft news). Pure functions, shared by the server and the tests.
 */

export type SourceId = "rtv" | "24ur" | "euronews" | "bbc" | "nyt" | "forbes" | "verge" | "reuters" | "ap" | "dw";
export type Topic = "war" | "politics" | "economy" | "tech" | "climate" | "health" | "sport" | "other";
export type Region = "slovenia" | "europe" | "world";

export const TOPICS: { id: Topic; label: string }[] = [
  { id: "war", label: "War & security" },
  { id: "politics", label: "Politics" },
  { id: "economy", label: "Economy & markets" },
  { id: "tech", label: "Tech" },
  { id: "climate", label: "Weather & climate" },
  { id: "health", label: "Health" },
  { id: "sport", label: "Sport" },
  { id: "other", label: "Everything else" },
];
export const REGIONS: { id: Region; label: string }[] = [
  { id: "slovenia", label: "Slovenia" },
  { id: "europe", label: "Europe" },
  { id: "world", label: "World" },
];

// Google News search feeds stand in for Reuters and AP, which closed their own RSS feeds.
const gnews = (site: string) => `https://news.google.com/rss/search?q=site:${site}+when:1d&hl=en-US&gl=US&ceid=US:en`;

export const SOURCES: { id: SourceId; name: string; note: string; lang: "sl" | "en"; feeds: string[] }[] = [
  { id: "rtv", name: "RTV SLO", note: "Slovenija, svet, gospodarstvo, znanost, EU", lang: "sl", feeds: ["01", "02", "04", "09", "16"].map((n) => `https://www.rtvslo.si/feeds/${n}.xml`) },
  { id: "24ur", name: "24ur", note: "without POP TV gossip", lang: "sl", feeds: ["https://www.24ur.com/rss"] },
  { id: "euronews", name: "Euronews", note: "", lang: "en", feeds: ["https://www.euronews.com/rss"] },
  { id: "bbc", name: "BBC", note: "world and business", lang: "en", feeds: ["https://feeds.bbci.co.uk/news/world/rss.xml", "https://feeds.bbci.co.uk/news/business/rss.xml"] },
  { id: "nyt", name: "NYT", note: "world and business, paywall", lang: "en", feeds: ["https://rss.nytimes.com/services/xml/rss/nyt/World.xml", "https://rss.nytimes.com/services/xml/rss/nyt/Business.xml"] },
  { id: "forbes", name: "Forbes", note: "business and innovation", lang: "en", feeds: ["https://www.forbes.com/business/feed/", "https://www.forbes.com/innovation/feed2"] },
  { id: "verge", name: "The Verge", note: "tech", lang: "en", feeds: ["https://www.theverge.com/rss/index.xml"] },
  { id: "reuters", name: "Reuters", note: "via Google News", lang: "en", feeds: [gnews("reuters.com")] },
  { id: "ap", name: "AP", note: "via Google News", lang: "en", feeds: [gnews("apnews.com")] },
  { id: "dw", name: "DW", note: "", lang: "en", feeds: ["https://rss.dw.com/rdf/rss-en-all"] },
];

export type RawItem = { title: string; link: string; summary: string; published: number | null };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
export function cleanText(s: string) {
  let t = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Entities first (feeds often escape their HTML), then tags, then entities left inside the text.
  const decode = (x: string) =>
    x.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(parseInt(e[1].toLowerCase() === "x" ? e.slice(2) : e.slice(1), e[1].toLowerCase() === "x" ? 16 : 10) || 32) : ENTITIES[e.toLowerCase()] ?? m,
    );
  t = decode(t);
  t = t.replace(/<[^>]+>/g, " ");
  t = decode(t);
  return t.replace(/\s+/g, " ").trim();
}

/** Items of an RSS 2.0, RSS 1.0 (RDF) or Atom feed. Tolerant: a broken item is skipped, not fatal. */
export function parseFeed(xml: string): RawItem[] {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/(item|entry)>/gi) ?? [];
  const out: RawItem[] = [];
  for (const b of blocks.slice(0, 200)) {
    const tag = (n: string) => {
      const m = b.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, "i"));
      return m ? cleanText(m[1]) : "";
    };
    const title = tag("title");
    let link = tag("link");
    if (!/^https?:\/\//.test(link)) {
      const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1]);
      const alt = links.find((a) => /rel=["']alternate["']/.test(a) || !/rel=/.test(a)) ?? links[0] ?? "";
      link = alt.match(/href=["']([^"']+)["']/)?.[1]?.replace(/&amp;/g, "&") ?? "";
    }
    if (!/^https?:\/\//.test(link)) link = tag("guid");
    const summary = tag("description") || tag("summary") || tag("content");
    const date = tag("pubDate") || tag("dc:date") || tag("published") || tag("updated");
    const t = date ? Date.parse(date) : NaN;
    if (title && /^https?:\/\//.test(link)) out.push({ title: title.slice(0, 300), link: link.slice(0, 1000), summary: summary.slice(0, 600), published: Number.isFinite(t) ? t : null });
  }
  return out;
}

/** "Headline - Reuters" from Google News → "Headline"; summaries there only repeat the headline. */
export function tidy(source: SourceId, it: RawItem): RawItem {
  if (source === "reuters" || source === "ap") {
    return { ...it, title: it.title.replace(/\s+[-–]\s+(Reuters|AP News|The Associated Press|Associated Press)$/i, ""), summary: "" };
  }
  let summary = it.summary;
  if (summary.startsWith(it.title)) summary = summary.slice(it.title.length).trim();
  return { ...it, summary };
}

/** Links that never carry news worth a level: 24ur's celebrity and lifestyle sections. */
export function skipLink(source: SourceId, link: string) {
  return source === "24ur" && /24ur\.com\/(popin|ovni|bibaleze|okusno|zdravje\/(lepota|prehrana))\b/i.test(link);
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (list: string) => list.split("|").map((w) => w.trim()).filter(Boolean);
const esc = (w: string) => w.replace(/[.*+?^${}()[\]\\]/g, "\\$&");
/** Matches any of the stems at a word start ("vojn" matches "vojna", "vojne"); "war$" matches the whole word only. */
const anyOf = (list: string) =>
  new RegExp(`(^|[^a-z0-9])(${words(list).map((w) => (w.endsWith("$") ? `${esc(w.slice(0, -1))}(?![a-z0-9])` : esc(w))).join("|")})`, "i");

const TOPIC_RULES: [Topic, RegExp][] = [
  ["war", anyOf("war$|wars$|warfare|invasion|invade|missile|airstrike|air strike|drone strike|troops|military|army|nato$|ceasefire|shelling|bombing|nuclear weapon|hostage|terror|frontline|vojn|vojak|vojsk|raket|premirj|obstrel|teror|dron|talec|talc|zveza nato")],
  ["climate", anyOf("earthquake|flood|storm|hurricane|typhoon|cyclone|wildfire|heatwave|heat wave|drought|climate|tornado|tsunami|blizzard|avalanche|landslide|potres|poplav|neurj|pozar|susa|podneb|toca|plaz|snezn|vihar|orkan")],
  ["health", anyOf("outbreak|virus|pandemic|epidemic|vaccine|hospital|measles|bird flu|disease|cancer|epidemij|bolnisn|cepiv|zdravstv|gripa|ospice|bolezen")],
  ["economy", anyOf("inflation|interest rate|rate cut|rate hike|ecb$|federal reserve|the fed$|central bank|gdp$|recession|tariff|stock market|stocks$|shares$|markets$|oil price|unemployment|earnings|bank$|banks$|budget|tax$|taxes$|trade war|trade deal|economy|economic|imf$|opec|bitcoin|inflacij|obrestn|bdp$|recesij|carin|borz|delnic|brezposeln|davk|davek|proracun|gospodars|ekonom|cene$|placa$|plac$|pokojnin|energent|elektrik|nafta|nafte|banka|banke")],
  ["tech", anyOf("artificial intelligence|ai model|ai$|openai|nvidia|chip$|chips$|chipmaker|semiconductor|software|cyber|hacker|hacked|smartphone|iphone|android|google|apple$|microsoft|meta$|tesla|spacex|robot|umetna inteligenca|umetne inteligence|kibern|tehnolog|racunalni")],
  ["politics", anyOf("election|government|parliament|minister|president|prime minister|resign|coalition|referendum|sanction|summit|court$|supreme court|lawmakers|congress|senate|white house|kremlin|policy|volitv|vlad$|vlada|vlade|vladi$|parlament|minist|predsednik|premier|odstop|koalicij|sankcij|ustavn|drzavni zbor|sodisc|zakon|poslan|stranka|stranke|evropska komisija")],
  ["sport", anyOf("football|soccer|nba$|nfl$|tennis|olympic|champions league|world cup|grand prix|formula 1|f1$|tour de france|league|nogomet|kosark|tenis|smucar|smucanj|olimpij|tekma|tekmi|prvenstv|doncic|pogacar|roglic|smucarski skoki|reprezent")],
];

const SEVERE = anyOf("killed|kills$|kill$|dead$|deaths$|death toll|invasion|invades|declares war|missile strike|missile attack|airstrike|nuclear weapon|nuclear strike|nuclear test|earthquake|tsunami|state of emergency|coup$|coup attempt|assassinat|explosion|mass shooting|evacuat|pandemic|market crash|defaults on|martial law|mobiliz|mrtv|umrl|smrt$|smrti$|zrtev|zrtv|potres|eksplozij|izredne razmere|evakuacij|vojna$|napad$|napadi$|napada$|strmoglav|ubit|ubil");
const WATCH = anyOf("sanction|tariff|export ban|export control|interest rate|rate cut|rate hike|inflation|recession|election|resign|strike$|strikes$|walkout|protest|ceasefire|summit|ecb$|federal reserve|opec|budget|ruling|lawsuit|layoff|bankrupt|shortage|price cap|sankcij|carin|obrestn|inflacij|volitv|odstop|stavk|protest|premirj|vrh eu|zakon|sodb|proracun|draginj|odpusc|stecaj|pomanjkanj|podrazit|pocenit");
const NEAR_SI = anyOf("slovenij|slovenia|sloven|ljubljan|maribor|kranj$|kranju$|gorenjsk|celje$|celju$|koper$|kopru$|novo mesto|jesenic|karavank|ljubelj|brnik|ptuj|velenj|nova gorica|murska sobota|kamnik|skofja loka|bled$|bledu$|radovljic|trzic|nlb$|krka$|gen-i|dars$|golob$|pirc musar|jansa$|janse$|janso$");
const NEAR_EU = anyOf("european union|ecb$|kyiv|kijev|russia|rusij|moscow|moskv|eu$|eu-|evropsk|bruselj|brussels|eurozone|evrsk|evro|euro$|schengen|von der leyen|europe|evrop|austria|avstrij|croatia|hrvas|italy|italian|ital$|italij|hungar|madzar|germany|german|nemc|nemsk|france$|french|francij|poland|polish|poljsk|ukrain|spain|spanish|spansk|netherlands|dutch|nizozem|uk$|britain|british|britan");
const SOFT = anyOf("celebrity|kardashian|royal baby|red carpet|dating app|divorce|wedding|pregnant|horoscope|love island|big brother|influencer|reality show|bachelor|oscars outfit|met gala|percent off|% off|deal:|deals:|best deals|on sale|coupon code|gift guide|best gifts|black friday|cyber monday|prime day|recipe|quiz$|how to watch|where to watch|trailer|episode|season finale|zvezdni|zvezdnik|estrad|resnicnostn|slavn|poroka$|poroki$|nosecn|locitev|horoskop|recepti$|kviz|ljubezen po domace|sanjski moski|zvezde plesejo|nagradna igra|popust");
const IRRELEVANT = anyOf("review:|review$|hands-on|hands on|how to|tips$|best$|podcast|watch:|video:|photos:|in pictures|opinion|remake|dlc$|gameplay|unboxing|nasvet|foto:|galerija|zanimivost");

export type Judged = { topic: Topic; region: Region; level: number; soft: boolean; reasons: string[] };

/** Rules: a topic, a region and a level from 1 (minor) to 4 by keywords. Level 5 is left to the AI. */
export function judge(source: SourceId, title: string, summary: string, link = ""): Judged {
  const text = fold(`${title} . ${summary}`);
  const head = fold(title);
  const topic = TOPIC_RULES.find(([, re]) => re.test(head))?.[0] ?? TOPIC_RULES.find(([, re]) => re.test(text))?.[0] ?? "other";
  const slFeed = source === "rtv" && /feeds\/01\.xml/.test(link);
  const region: Region = NEAR_SI.test(text) || slFeed ? "slovenia" : NEAR_EU.test(text) ? "europe" : "world";
  const reasons: string[] = [];
  let score = 0;
  const add = (n: number, why: string) => {
    score += n;
    reasons.push(why);
  };
  if (SEVERE.test(head)) add(2.5, "severe +2.5");
  else if (SEVERE.test(text)) add(1.5, "severe +1.5");
  if (WATCH.test(text)) add(1.5, "watch +1.5");
  if (region === "slovenia") add(1, "near you +1");
  else if (region === "europe") add(0.5, "Europe +0.5");
  if (topic === "war" || topic === "politics" || topic === "economy") add(0.5, `${topic} +0.5`);
  const soft = SOFT.test(text) || skipLink(source, link);
  if (IRRELEVANT.test(head)) add(-1.5, "irrelevant −1.5");
  if (topic === "sport") add(-0.5, "sport −0.5");
  if (!reasons.length) reasons.push("base only");
  return { topic, region, level: Math.max(1, Math.min(4, Math.round(1 + score))), soft, reasons };
}

/** Words of a headline for matching the same story across sources. */
const STOP = new Set(words("the|a|an|and|or|of|to|in|on|for|with|by|at|from|as|is|are|was|were|be|has|have|had|after|over|amid|into|its|it|this|that|says|said|new|more|than|about|up|out|will|can|could|would|not|no|but|his|her|their|they|he|she|we|you|in|na|v|za|je|in|ki|se|so|bo|bi|pa|da|z|s|o|po|pri|od|do|ter|ali|tudi|kot|ob|iz|med|pred|nad|pod|ne"));
export function signature(title: string) {
  return new Set(fold(title).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w)));
}
export function similar(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}
/** Two headlines tell the same story: at least 3 shared words and most of the shorter one. */
export function sameStory(a: Set<string>, b: Set<string>) {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  if (n < 3) return false;
  return n / (a.size + b.size - n) >= 0.45 || n / Math.min(a.size, b.size) >= 0.75;
}

/** alert: a phone notification for stories of this level and up (0 = off). */
export type NewsPrefs = { sourcesOff: SourceId[]; topicsOff: Topic[]; minLevel: number; boost: string[]; hide: string[]; alert: 0 | 4 | 5 };
export const DEFAULT_PREFS: NewsPrefs = { sourcesOff: [], topicsOff: [], minLevel: 2, boost: [], hide: [], alert: 0 };

export function cleanPrefs(v: unknown): NewsPrefs {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const list = (x: unknown, max = 30) =>
    (Array.isArray(x) ? x : typeof x === "string" ? x.split(",") : [])
      .map((w) => String(w).trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, max);
  const ids = new Set(SOURCES.map((s) => s.id as string));
  const tops = new Set(TOPICS.map((t) => t.id as string));
  const lvl = Number(o.minLevel);
  return {
    sourcesOff: list(o.sourcesOff).filter((s) => ids.has(s)) as SourceId[],
    topicsOff: list(o.topicsOff).filter((s) => tops.has(s)) as Topic[],
    minLevel: Number.isInteger(lvl) && lvl >= 1 && lvl <= 5 ? lvl : DEFAULT_PREFS.minLevel,
    boost: list(o.boost),
    hide: list(o.hide),
    alert: o.alert === 4 || o.alert === 5 ? o.alert : 0,
  };
}

/** The user's words: one that a story mentions makes it a level higher (never 5); a hide word removes it. */
export function personal(level: number, text: string, prefs: NewsPrefs) {
  const t = fold(text);
  const has = (w: string) => anyOf(fold(w)).test(t);
  if (prefs.hide.some(has)) return { level, hidden: true, boosted: false };
  const boosted = level < 4 && prefs.boost.some(has);
  return { level: boosted ? level + 1 : level, hidden: false, boosted };
}

export const LEVELS: { level: number; name: string; meaning: string }[] = [
  { level: 5, name: "Breaking", meaning: "Historic or affects millions: a war starts, a deadly disaster, a market crash." },
  { level: 4, name: "Major", meaning: "Big national or world news: central bank decisions, election results, deadly accidents, EU laws." },
  { level: 3, name: "Notable", meaning: "Worth knowing: policy, economy, big tech and science news." },
  { level: 2, name: "Routine", meaning: "Ordinary news of the day." },
  { level: 1, name: "Minor", meaning: "Small stories, sport results, features." },
];

/** A stored headline with the rules' and the AI's verdicts. */
export type NewsRow = {
  id: string;
  source: SourceId;
  title: string;
  summary: string;
  link: string;
  published: number;
  seen: number;
  topic: Topic;
  region: Region;
  level: number;
  soft: boolean;
  reasons: string[];
  aiLevel: number | null;
  aiTopic: Topic | null;
  aiSoft: boolean | null;
  aiWhy: string | null;
};

export type Story = {
  id: string;
  title: string;
  summary: string;
  link: string;
  source: SourceId;
  published: number;
  seen: number;
  topic: Topic;
  region: Region;
  level: number;
  why: string | null;
  reasons: string[];
  ai: boolean;
  /** What the keyword rules alone gave, and what the AI gave (null until rated). */
  ruleLevel: number;
  aiLevel: number | null;
  boosted: boolean;
  also: { source: SourceId; link: string; id: string }[];
  /** Market symbols the story may move (by keyword), at most three. */
  movers: string[];
};

/**
 * Keyword → Yahoo symbol for "may move" chips. Checked against the title and summary, in this order.
 * Names stay short because they are shown as chips.
 */
export const MOVERS: { re: RegExp; symbol: string; label: string }[] = [
  { re: /\b(oil|crude|opec|brent|nafta|nafte)\b/i, symbol: "BZ=F", label: "Brent" },
  { re: /\b(gas prices?|natural gas|plin\w*)\b/i, symbol: "TTF=F", label: "EU gas" },
  { re: /\b(gold|zlato|zlata)\b/i, symbol: "GC=F", label: "Gold" },
  { re: /\b(ecb|ecb's|lagarde|euro ?zone|evr(o|a|u|om)|evrsk\w*|ecb-ja)\b/i, symbol: "EURUSD=X", label: "EUR/USD" },
  { re: /\b(fed|powell|treasury|wall street|s&p|nasdaq|dow jones|tariffs?|carin\w*)\b/i, symbol: "^GSPC", label: "S&P 500" },
  { re: /\b(dax|bundestag|merz|germany's economy|german economy)\b/i, symbol: "^GDAXI", label: "DAX" },
  { re: /\b(bitcoin|crypto\w*|kriptovalut\w*)\b/i, symbol: "BTC-USD", label: "Bitcoin" },
  { re: /\bnvidia\b/i, symbol: "NVDA", label: "NVDA" },
  { re: /\b(apple|iphone)\b/i, symbol: "AAPL", label: "AAPL" },
  { re: /\b(microsoft|openai)\b/i, symbol: "MSFT", label: "MSFT" },
  { re: /\b(google|alphabet|gemini)\b/i, symbol: "GOOGL", label: "GOOGL" },
  { re: /\b(tesla|musk)\b/i, symbol: "TSLA", label: "TSLA" },
  { re: /\b(amazon)\b/i, symbol: "AMZN", label: "AMZN" },
  { re: /\b(meta|facebook|instagram|zuckerberg)\b/i, symbol: "META", label: "META" },
  { re: /\b(bmw)\b/i, symbol: "BMW.DE", label: "BMW" },
  { re: /\b(mercedes|daimler)\b/i, symbol: "MBG.DE", label: "Mercedes" },
  { re: /\b(volkswagen|vw|porsche|audi)\b/i, symbol: "VOW3.DE", label: "VW" },
  { re: /\b(krka)\b/i, symbol: "KRKG.LJ", label: "Krka" },
  { re: /\b(petrol d\.?d\.?|nlb)\b/i, symbol: "NLBR.LJ", label: "NLB" },
];

/** Symbols a headline may move, by keyword; at most three. */
export function moversFor(text: string): string[] {
  const out: string[] = [];
  for (const m of MOVERS) if (m.re.test(text) && !out.includes(m.symbol)) out.push(m.symbol);
  return out.slice(0, 3);
}

/**
 * Stories for one reader: gossip and switched-off sources dropped, the same story from several outlets
 * merged (three or more outlets lift it a level, to 4 at most), the reader's boost and hide words applied.
 */
export function buildStories(rows: NewsRow[], prefs: NewsPrefs): Story[] {
  const off = new Set(prefs.sourcesOff);
  const items = rows
    .filter((r) => !off.has(r.source) && !r.soft && r.aiSoft !== true)
    .map((r) => ({ r, level: r.aiLevel ?? r.level, sig: signature(r.title) }))
    .sort((a, b) => b.level - a.level || b.r.published - a.r.published);
  const groups: { lead: (typeof items)[number]; sig: Set<string>; members: (typeof items)[number][] }[] = [];
  for (const it of items) {
    const g = it.sig.size >= 3 ? groups.find((x) => sameStory(x.sig, it.sig)) : undefined;
    if (g) g.members.push(it);
    else groups.push({ lead: it, sig: it.sig, members: [it] });
  }
  const topicsOff = new Set(prefs.topicsOff);
  const out: Story[] = [];
  for (const g of groups) {
    const { r } = g.lead;
    const topic = r.aiTopic && r.aiTopic !== "other" ? r.aiTopic : r.topic;
    if (topicsOff.has(topic)) continue;
    const sources = new Set(g.members.map((m) => m.r.source));
    let level = g.lead.level;
    const reasons = [...r.reasons];
    if (sources.size >= 3 && level < 4) {
      level++;
      reasons.push(`${sources.size} outlets +1`);
    }
    const p = personal(level, `${r.title} . ${r.summary}`, prefs);
    if (p.hidden) continue;
    if (p.boosted) reasons.push("your word +1");
    const firstSeen = Math.min(...g.members.map((m) => m.r.seen));
    out.push({
      id: r.id,
      title: r.title,
      summary: r.summary.slice(0, 320),
      link: r.link,
      source: r.source,
      published: Math.max(...g.members.map((m) => m.r.published)),
      seen: firstSeen,
      topic,
      region: r.region,
      level: p.level,
      why: r.aiWhy,
      reasons,
      ai: r.aiLevel != null,
      ruleLevel: r.level,
      aiLevel: r.aiLevel,
      boosted: p.boosted,
      also: g.members.slice(1).filter((m, i, a) => m.r.source !== r.source && a.findIndex((x) => x.r.source === m.r.source) === i).map((m) => ({ source: m.r.source, link: m.r.link, id: m.r.id })),
      movers: p.level >= 3 ? moversFor(`${r.title} . ${r.summary}`) : [],
    });
  }
  return out;
}
