import type { Region, SourceId, Story, Topic } from "@/lib/newsRules";

/** The News tab's filters, kept in the browser between visits. */
export type NewsFilters = {
  /** Lowest level shown; null = the level from the news settings. */
  min: number | null;
  topic: Topic | "all";
  region: Region | "all";
  source: SourceId | "all";
  hours: number;
  sort: "level" | "new";
  tidy: boolean;
  /** All stories, only those new since the last visit, or the saved ones. */
  view: "all" | "new" | "saved";
};

export const HOURS = [6, 24, 72];

export const DEFAULT_FILTERS: NewsFilters = {
  min: null,
  topic: "all",
  region: "all",
  source: "all",
  hours: 24,
  sort: "level",
  tidy: true,
  view: "all",
};

const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T =>
  typeof v === "string" && (ok as readonly string[]).includes(v) ? (v as T) : d;

/** Filters read back from the browser: anything unknown falls back to the default. */
export function cleanFilters(
  raw: unknown,
  known: { topics: string[]; regions: string[]; sources: string[] },
): NewsFilters {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const min = typeof o.min === "number" && Number.isInteger(o.min) && o.min >= 1 && o.min <= 5 ? o.min : null;
  return {
    min,
    topic: pick(o.topic, ["all", ...known.topics] as (Topic | "all")[], "all"),
    region: pick(o.region, ["all", ...known.regions] as (Region | "all")[], "all"),
    source: pick(o.source, ["all", ...known.sources] as (SourceId | "all")[], "all"),
    hours: typeof o.hours === "number" && HOURS.includes(o.hours) ? o.hours : DEFAULT_FILTERS.hours,
    sort: pick(o.sort, ["level", "new"] as const, "level"),
    tidy: typeof o.tidy === "boolean" ? o.tidy : true,
    // "Saved" and "New" are for this visit only; the next one starts with everything.
    view: "all",
  };
}

/** True when the filters narrow the list beyond the defaults (the level from settings counts as default). */
export function narrowed(f: NewsFilters, defaultMin: number) {
  return (
    (f.min ?? defaultMin) !== defaultMin ||
    f.topic !== "all" ||
    f.region !== "all" ||
    f.source !== "all" ||
    f.hours !== DEFAULT_FILTERS.hours ||
    !f.tidy ||
    f.view !== "all"
  );
}

export const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Search words: each one must appear somewhere in the headline, summary or outlet. */
export const searchWords = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** Every outlet's id of a story (it is merged across outlets, and the lead outlet can change). */
export const storyIds = (s: Pick<Story, "id" | "also">) => [s.id, ...s.also.map((a) => a.id)];

export const inSet = (set: Set<string>, s: Pick<Story, "id" | "also">) => storyIds(s).some((id) => set.has(id));

/** "Hide irrelevant": what the rules call irrelevant, and level 1. */
export const irrelevant = (s: Story) => s.level <= 1 || s.reasons.some((r) => r.startsWith("irrelevant"));

export type FilterContext = {
  now: number;
  /** Last visit (ms); stories first read after it are new. Null on the first visit. */
  since: number | null;
  hidden: Set<string>;
  words: string[];
  sourceName: (id: SourceId) => string;
};

export const isNew = (s: Story, since: number | null) => since != null && s.seen > since;

/**
 * Whether a story passes the filters. skip leaves one filter out, so a chip can show how many
 * stories it would give (the count next to "Europe" is with every other filter as it is).
 */
export function passes(
  s: Story,
  f: NewsFilters,
  min: number,
  c: FilterContext,
  skip?: "topic" | "region" | "source" | "level",
) {
  if (s.published <= c.now - f.hours * 3600e3) return false;
  if (inSet(c.hidden, s)) return false;
  if (f.view === "new" && !isNew(s, c.since)) return false;
  if (skip !== "level" && s.level < min) return false;
  if (skip !== "topic" && f.topic !== "all" && s.topic !== f.topic) return false;
  if (skip !== "region" && f.region !== "all" && s.region !== f.region) return false;
  if (skip !== "source" && f.source !== "all" && s.source !== f.source && !s.also.some((a) => a.source === f.source)) return false;
  if (f.tidy && irrelevant(s)) return false;
  if (c.words.length) {
    const text = fold(
      `${s.title} ${s.summary} ${[s.source, ...s.also.map((a) => a.source)].map(c.sourceName).join(" ")}`,
    );
    if (!c.words.every((w) => text.includes(w))) return false;
  }
  return true;
}

export const byLevel = (a: Story, b: Story) => b.level - a.level || b.published - a.published;
export const byTime = (a: Story, b: Story) => b.published - a.published;

/** Add an id to a remembered list (read, hidden), newest last, at most cap long. */
export function remember(list: string[], ids: string[], cap = 400) {
  const out = list.filter((x) => !ids.includes(x));
  out.push(...ids);
  return out.slice(-cap);
}
