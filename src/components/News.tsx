"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  NewsPrefs,
  SourceId,
  Story,
  Topic,
  Region,
} from "@/lib/newsRules";
import type { SavedStory } from "@/lib/news";
import {
  byLevel,
  byTime,
  cleanFilters,
  DEFAULT_FILTERS,
  HOURS,
  inSet,
  isNew,
  narrowed,
  passes,
  remember,
  searchWords,
  storyIds,
  fold,
  type FilterContext,
  type NewsFilters,
} from "@/lib/newsFilter";
import Seg from "./Seg";

type Data = {
  stories: Story[];
  moves?: Record<string, { label: string; pct: number | null }>;
  saved?: SavedStory[];
  prefs: NewsPrefs;
  updatedAt: string | null;
  status: Record<
    string,
    { ok: number; failed: number; items: number; error?: string }
  > | null;
  aiPending: number;
  ai: boolean;
  sources: { id: SourceId; name: string; note: string }[];
  topics: { id: Topic; label: string }[];
  regions: { id: Region; label: string }[];
  levels: { level: number; name: string; meaning: string }[];
};

async function call<T>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (r.status === 401) location.href = "/login";
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

function ago(t: number, now: number) {
  const m = Math.max(0, Math.round((now - t) / 60e3));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

const HOUR_LABEL: Record<number, string> = { 6: "6 h", 24: "24 h", 72: "3 days" };

const F_KEY = "oos-news-filters";
const VISIT_KEY = "oos-news-visit";
const READ_KEY = "oos-news-read";
const HIDDEN_KEY = "oos-news-hidden";

function readJSON(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
function writeJSON(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
}
const readIds = (key: string) => {
  const v = readJSON(key);
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string").slice(-400)
    : [];
};

/**
 * When the last visit began. A visit is a stretch of looking at the news; a gap of more than 30 minutes
 * starts a new one, so reloading the page keeps the "New" marks.
 */
function visitSince(now: number): number | null {
  const v = readJSON(VISIT_KEY) as { prev?: number; last?: number } | null;
  const last = typeof v?.last === "number" ? v.last : 0;
  const prev = typeof v?.prev === "number" ? v.prev : null;
  const next =
    now - last > 30 * 60e3
      ? { prev: last || null, last: now }
      : { prev, last: now };
  writeJSON(VISIT_KEY, next);
  return next.prev;
}

/** A saved story that has left the feed, drawn like the others. */
const asStory = (x: SavedStory): Story => ({
  id: x.id,
  title: x.title,
  summary: x.summary,
  link: x.link,
  source: x.source,
  published: x.published,
  seen: x.savedAt,
  topic: x.topic,
  region: x.region as Region,
  level: x.level,
  why: null,
  reasons: [],
  ai: false,
  ruleLevel: x.level,
  aiLevel: null,
  boosted: false,
  also: [],
  movers: [],
});

/** The rules' score and the AI's verdict in one line, e.g. "severe +2.5 · watch +1.5 · AI agrees L3". */
function scoreLine(s: Story) {
  const parts = s.reasons.filter((r) => r !== "base only" && r !== "rule");
  if (s.aiLevel != null)
    parts.push(
      s.aiLevel === s.ruleLevel
        ? `AI agrees L${s.aiLevel}`
        : `AI says L${s.aiLevel} (rules L${s.ruleLevel})`,
    );
  else parts.push(`rules L${s.ruleLevel}`);
  return parts.join(" · ");
}

/** One headline: a big level number with a meter, outlets, time, region, what it may move, why. */
function Item({
  s,
  d,
  now,
  short,
  fresh,
  read,
  saved,
  archived,
  onOpen,
  onSave,
  onHide,
}: {
  s: Story;
  d: Data;
  now: number;
  short?: boolean;
  /** First read after the last visit. */
  fresh?: boolean;
  /** Opened before: drawn quieter. */
  read?: boolean;
  saved?: boolean;
  /** A saved copy that has left the feed: no score. */
  archived?: boolean;
  onOpen?: () => void;
  onSave?: () => void;
  onHide?: () => void;
}) {
  const src = (id: SourceId) => d.sources.find((x) => x.id === id)?.name ?? id;
  const lv = d.levels.find((l) => l.level === s.level);
  const region = d.regions.find((r) => r.id === s.region)?.label;
  const moves = s.movers
    .map((m) => ({ sym: m, ...(d.moves?.[m] ?? { label: m, pct: null }) }))
    .slice(0, 3);
  return (
    <li
      className={`nw-item l${s.level}${read ? " read" : ""}${onSave || onHide ? " has-act" : ""}`}
    >
      <div
        className="nw-lvl"
        title={`Level ${s.level} · ${lv?.name ?? ""}`}
        aria-label={`Level ${s.level}, ${lv?.name ?? ""}`}
      >
        <b>{s.level}</b>
        <span className="nw-dots" aria-hidden>
          {[1, 2, 3, 4, 5].map((n) => (
            <i key={n} className={n <= s.level ? "on" : ""} />
          ))}
        </span>
      </div>
      <div className="nw-body">
        <p className="nw-meta">
          <b>
            {src(s.source)}
            {s.also.map((a) => (
              <span key={a.id}>
                {" + "}
                <a href={a.link} target="_blank" rel="noopener noreferrer">
                  {src(a.source)}
                </a>
              </span>
            ))}
          </b>{" "}
          · {ago(s.published, now)}
          {!short && region ? ` · ${region}` : ""}
          {fresh && <span className="nw-new">New</span>}
        </p>
        <a
          className="nw-t"
          href={s.link}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpen}
          onAuxClick={onOpen}
        >
          {s.title}
        </a>
        {!short && moves.length > 0 && (
          <p className="nw-moves">
            <span className="nw-mv-h">May move</span>
            {moves.map((m) => (
              <span
                key={m.sym}
                className={`nw-mv ${m.pct == null ? "" : m.pct > 0 ? "up" : m.pct < 0 ? "down" : ""}`}
                title={m.sym}
              >
                {m.label}
                {m.pct != null &&
                  ` ${m.pct > 0 ? "+" : m.pct < 0 ? "−" : ""}${Math.abs(m.pct).toFixed(1)} %`}
              </span>
            ))}
          </p>
        )}
        {!short && s.summary && <p className="nw-sum">{s.summary}</p>}
        {s.why && <p className="nw-why">{s.why}</p>}
        {!short && !archived && (
          <p className="nw-score">Score: {scoreLine(s)}</p>
        )}
      </div>
      {(onSave || onHide) && (
        <div className="nw-act">
          {onSave && (
            <button
              className={`nw-ab ${saved ? "on" : ""}`}
              onClick={onSave}
              aria-pressed={saved}
              aria-label={saved ? "Remove from saved" : "Save for later"}
              title={saved ? "Remove from saved" : "Save for later"}
            >
              {saved ? "★" : "☆"}
            </button>
          )}
          {onHide && (
            <button
              className="nw-ab"
              onClick={onHide}
              aria-label="Hide this story"
              title="Hide this story"
            >
              ×
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const STATE = ["", "Calm", "Calm", "Elevated", "High", "Critical"];

/** The highest level in the last 6 hours, and whether it went up from the 6 hours before. */
function threat(list: Story[], now: number) {
  const max = (from: number, to: number) =>
    list
      .filter((s) => s.published > from && s.published <= to)
      .reduce((m, s) => Math.max(m, s.level), 1);
  const lvl = max(now - 6 * 3600e3, now);
  return {
    lvl,
    rising: lvl >= 3 && lvl > max(now - 12 * 3600e3, now - 6 * 3600e3),
  };
}

/** Settings: levels explained, outlets and topics on or off, boost and hide words, phone alerts. */
function SettingsForm({ d }: { d: Data }) {
  const [p, setP] = useState<NewsPrefs>(d.prefs);
  const [boost, setBoost] = useState(d.prefs.boost.join(", "));
  const [hide, setHide] = useState(d.prefs.hide.join(", "));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const toggle = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const words = (s: string) =>
    s
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const j = await call<Data>("/api/news", "PUT", {
        ...p,
        boost: words(boost),
        hide: words(hide),
      });
      // The News card listens and redraws with the new settings.
      window.dispatchEvent(new CustomEvent("oos:news", { detail: j }));
      setMsg("Saved.");
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nw-set" onSubmit={submit}>
      <h3 className="set-h">News sources</h3>
      <ul className="set-toggles">
        {d.sources.map((s) => {
          const st = d.status?.[s.id];
          const on = !p.sourcesOff.includes(s.id);
          const failed = st && st.ok === 0 && st.failed > 0;
          return (
            <li key={s.id}>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    setP({ ...p, sourcesOff: toggle(p.sourcesOff, s.id) })
                  }
                />
                <span className="switch-ui" aria-hidden />
                <span>
                  <b>{s.name}</b>
                  {s.note && <span className="muted"> · {s.note}</span>}
                  {failed && (
                    <span className="nw-warn" title={st?.error ?? ""}>
                      {" "}
                      · not reachable
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <label className="set-row">
        <span>Show news from level</span>
        <select
          value={p.minLevel}
          onChange={(e) => setP({ ...p, minLevel: Number(e.target.value) })}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n} · {d.levels.find((l) => l.level === n)?.name}
              {n < 5 ? " and up" : ""}
            </option>
          ))}
        </select>
      </label>

      <h3 className="set-h">Topics</h3>
      <ul className="set-toggles two">
        {d.topics.map((t) => (
          <li key={t.id}>
            <label className="switch">
              <input
                type="checkbox"
                checked={!p.topicsOff.includes(t.id)}
                onChange={() =>
                  setP({ ...p, topicsOff: toggle(p.topicsOff, t.id) })
                }
              />
              <span className="switch-ui" aria-hidden />
              <span>{t.label}</span>
            </label>
          </li>
        ))}
      </ul>

      <label className="set-field">
        More important when it mentions
        <input
          value={boost}
          onChange={(e) => setBoost(e.target.value)}
          placeholder="e.g. BMW, ECB, Gorenjska"
          maxLength={600}
        />
      </label>
      <label className="set-field">
        Hide stories that mention
        <input
          value={hide}
          onChange={(e) => setHide(e.target.value)}
          placeholder="e.g. transfer, horoscope"
          maxLength={600}
        />
      </label>
      <label className="set-row">
        <span>Phone alert from level</span>
        <select
          value={p.alert}
          onChange={(e) =>
            setP({
              ...p,
              alert: Number(e.target.value) as NewsPrefs["alert"],
            })
          }
        >
          <option value={0}>Off</option>
          <option value={5}>5 · breaking only</option>
          <option value={4}>4 · major and breaking</option>
        </select>
      </label>
      <p className="muted small">
        Alerts need phone notifications on (above). At most two a run, each
        story once.
      </p>
      <div className="row-btns">
        <button className="btn" disabled={busy}>
          {busy ? "Saving…" : "Save news settings"}
        </button>
        {msg && (
          <span className="muted" role="status">
            {msg}
          </span>
        )}
      </div>

      <details className="help">
        <summary>How a level is set</summary>
        <ul className="nw-levels">
          {d.levels.map((l) => (
            <li key={l.level} className={`nw-item l${l.level}`}>
              <span className="nw-lvl">{l.level}</span>
              <div>
                <b>{l.name}</b> <span className="muted">{l.meaning}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="muted small">
          {d.ai
            ? "An AI (Groq) rates every new headline. Until it has, keyword rules give the level: deaths, war, disasters, rates and elections raise it; news about Slovenia +1, Europe +0.5; sport −0.5. The same story from 3 or more outlets goes up a level. Gossip, deals and celebrity news are left out."
            : "Keyword rules give the level: deaths, war, disasters, rates and elections raise it; news about Slovenia +1, Europe +0.5; sport −0.5. The same story from 3 or more outlets goes up a level. Gossip, deals and celebrity news are left out."}
        </p>
      </details>
    </form>
  );
}

/** News settings in the settings drawer: loads what it needs. */
export function NewsSettings() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    call<Data>("/api/news")
      .then(setD)
      .catch((e) => setErr((e as Error).message));
  }, []);
  if (err) return <p className="err small">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  return <SettingsForm d={d} />;
}

/** Opens the settings drawer at a section (the dashboard listens). */
export function openSettings(section: string) {
  window.dispatchEvent(new CustomEvent("oos:settings", { detail: section }));
}


/** One row of chips with a label; scrolls sideways on a phone instead of wrapping. */
function ChipRow<T extends string>({
  label,
  items,
  value,
  onPick,
}: {
  label: string;
  items: { id: T; name: string; n?: number }[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="nw-row" role="group" aria-label={label}>
      <span className="nw-row-h">{label}</span>
      <div className="nw-scroll">
        {items.map((x) => (
          <button
            key={x.id}
            className={`chip ${value === x.id ? "on" : ""}`}
            aria-pressed={value === x.id}
            onClick={() => onPick(x.id)}
          >
            {x.name}
            {x.n != null && <small>{x.n}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function News({
  compact,
  onMore,
}: {
  compact?: boolean;
  onMore?: () => void;
}) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [f, setF] = useState<NewsFilters>(DEFAULT_FILTERS);
  const [fReady, setFReady] = useState(false);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(40);
  const [since, setSince] = useState<number | null>(null);
  const [read, setRead] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [lastHidden, setLastHidden] = useState<string[] | null>(null);
  const [note, setNote] = useState("");
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem("oos-news-alert-off"));
    } catch {}
  }, []);
  const polls = useRef(0);

  // The full News tab remembers its visit, what was opened and hidden; the Today card does not.
  useEffect(() => {
    if (compact) return;
    setSince(visitSince(Date.now()));
    setRead(readIds(READ_KEY));
    setHidden(readIds(HIDDEN_KEY));
    const back = () => {
      if (document.visibilityState === "visible")
        setSince(visitSince(Date.now()));
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [compact]);

  const load = useCallback(
    async (refresh = false) => {
      try {
        const j = await call<Data>(`/api/news${refresh ? "?refresh=1" : ""}`);
        setD(j);
        setNow(Date.now());
        setErr("");
        if (!compact) visitSince(Date.now());
      } catch (e) {
        setErr((e as Error).message);
      }
    },
    [compact],
  );

  // Filters from the last visit, once the lists they refer to are known.
  useEffect(() => {
    if (!d || fReady || compact) return;
    setF(
      cleanFilters(readJSON(F_KEY), {
        topics: d.topics.map((t) => t.id),
        regions: d.regions.map((r) => r.id),
        sources: d.sources.map((x) => x.id),
      }),
    );
    setFReady(true);
  }, [d, fReady, compact]);
  useEffect(() => {
    if (fReady) writeJSON(F_KEY, { ...f, view: "all" });
  }, [f, fReady]);

  const set = (patch: Partial<NewsFilters>) => {
    setF((x) => ({ ...x, ...patch }));
    setShown(40);
  };

  // Settings saved in the drawer come back here; their level becomes the one shown.
  useEffect(() => {
    const on = (e: Event) => {
      const j = (e as CustomEvent<Data>).detail;
      setD((old) => ({ ...j, saved: j.saved ?? old?.saved }));
      setF((x) => ({ ...x, min: null }));
    };
    addEventListener("oos:news", on);
    return () => removeEventListener("oos:news", on);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 5 * 60e3);
    return () => clearInterval(t);
  }, [load]);

  // New headlines are rated by AI after the answer: look again shortly, a few times at most.
  useEffect(() => {
    if (!d || polls.current >= 3) return;
    if (d.aiPending > 0 || (!d.stories.length && !d.updatedAt)) {
      const t = setTimeout(() => {
        polls.current++;
        load();
      }, 20e3);
      return () => clearTimeout(t);
    }
  }, [d, load]);

  async function refresh() {
    setBusy(true);
    polls.current = 0;
    await load(true);
    setBusy(false);
  }

  const readSet = useMemo(() => new Set(read), [read]);
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const savedList = useMemo(() => d?.saved ?? [], [d]);
  const savedSet = useMemo(
    () => new Set(savedList.map((x) => x.id)),
    [savedList],
  );
  const min = f.min ?? d?.prefs.minLevel ?? 2;
  const words = useMemo(() => searchWords(q), [q]);
  const ctx = useMemo<FilterContext>(
    () => ({
      now,
      since,
      hidden: hiddenSet,
      words,
      sourceName: (id) => d?.sources.find((x) => x.id === id)?.name ?? id,
    }),
    [now, since, hiddenSet, words, d],
  );

  const facets = useMemo(() => {
    const out = {
      level: [0, 0, 0, 0, 0],
      topic: new Map<string, number>(),
      region: new Map<string, number>(),
      source: new Map<string, number>(),
      sourceAll: 0,
      fresh: 0,
      total: 0,
    };
    if (!d) return out;
    const all = { ...f, view: "all" as const };
    for (const s of d.stories) {
      if (passes(s, all, min, ctx, "level"))
        for (let n = 1; n <= s.level; n++) out.level[n - 1]++;
      if (passes(s, f, min, ctx, "topic"))
        out.topic.set(s.topic, (out.topic.get(s.topic) ?? 0) + 1);
      if (passes(s, f, min, ctx, "region"))
        out.region.set(s.region, (out.region.get(s.region) ?? 0) + 1);
      if (passes(s, f, min, ctx, "source")) {
        out.sourceAll++;
        for (const id of new Set([s.source, ...s.also.map((a) => a.source)]))
          out.source.set(id, (out.source.get(id) ?? 0) + 1);
      }
      if (isNew(s, since) && passes(s, all, min, ctx)) out.fresh++;
      if (
        s.published > now - f.hours * 3600e3 &&
        !inSet(hiddenSet, s) &&
        s.level >= min
      )
        out.total++;
    }
    return out;
  }, [d, f, min, ctx, since, now, hiddenSet]);

  const list = useMemo(() => {
    if (!d) return [];
    if (f.view === "saved") {
      // Saved stories: the live one while it is still in the feed, else the kept copy. Only search applies.
      return savedList
        .map((x) => {
          const live = d.stories.find((s) => inSet(new Set([x.id]), s));
          return { s: live ?? asStory(x), archived: !live };
        })
        .filter(
          ({ s }) =>
            !words.length ||
            words.every((w) =>
              fold(`${s.title} ${s.summary} ${ctx.sourceName(s.source)}`).includes(w),
            ),
        );
    }
    return d.stories
      .filter((s) => passes(s, f, min, ctx))
      .sort(f.sort === "level" ? byLevel : byTime)
      .map((s) => ({ s, archived: false }));
  }, [d, f, min, ctx, savedList, words]);

  // The newest major story of the last 12 hours, until it is put away.
  const alert = useMemo(
    () =>
      d
        ? ([...d.stories]
            .filter((s) => s.level >= 4 && s.published > now - 12 * 3600e3)
            .sort((a, b) => b.published - a.published)[0] ?? null)
        : null,
    [d, now],
  );
  const th = useMemo(() => threat(d?.stories ?? [], now), [d, now]);

  function open(s: Story) {
    const next = remember(read, storyIds(s));
    setRead(next);
    writeJSON(READ_KEY, next);
  }
  function hide(s: Story) {
    const ids = storyIds(s);
    const next = remember(hidden, ids);
    setHidden(next);
    writeJSON(HIDDEN_KEY, next);
    setLastHidden(ids);
  }
  function unhide(ids: string[] | "all") {
    const next = ids === "all" ? [] : hidden.filter((x) => !ids.includes(x));
    setHidden(next);
    writeJSON(HIDDEN_KEY, next);
    setLastHidden(null);
  }
  async function toggleSave(s: Story) {
    setNote("");
    const on = inSet(savedSet, s);
    try {
      const j = await call<{ saved: SavedStory[] }>(
        on
          ? `/api/news/saved?id=${encodeURIComponent(storyIds(s).find((id) => savedSet.has(id)) ?? s.id)}`
          : "/api/news/saved",
        on ? "DELETE" : "POST",
        on ? undefined : { id: s.id },
      );
      setD((old) => (old ? { ...old, saved: j.saved } : old));
    } catch (e) {
      setNote((e as Error).message);
    }
  }

  if (compact) {
    // Overview of the last 24 hours: level, where it happens, what about, then the top stories.
    const day = d
      ? d.stories.filter((s) => s.published > now - 24 * 3600e3 && s.level >= 3)
      : [];
    const top = [...day].sort(byLevel).slice(0, 4);
    const regions = (d?.regions ?? []).map((r) => {
      const list = day.filter((s) => s.region === r.id);
      return {
        ...r,
        n: list.length,
        max: list.reduce((m, s) => Math.max(m, s.level), 0),
      };
    });
    const topics = (d?.topics ?? [])
      .map((t) => ({ ...t, n: day.filter((s) => s.topic === t.id).length }))
      .filter((t) => t.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 5);
    return (
      <section className="card nw nw-compact">
        <div className="nw-head">
          <h2>News · 24 h</h2>
          {d && (
            <span
              className={`nw-threat l${th.lvl}`}
              title="Highest level in the last 6 hours"
            >
              LVL {th.lvl} · {th.rising ? "Escalating" : STATE[th.lvl]}
            </span>
          )}
        </div>
        {!d && !err && <p className="muted">Reading the news…</p>}
        {err && <p className="muted">{err}</p>}
        {d && alert && alert.id !== dismissed && (
          <p className={`nw-alert l${alert.level} small`}>
            <b>Alert · LVL {alert.level}</b>
            <a href={alert.link} target="_blank" rel="noopener noreferrer">
              {alert.title}
            </a>
          </p>
        )}
        {d && (
          <>
            <ul className="nw-regions" aria-label="Notable stories by region">
              {regions.map((r) => (
                <li key={r.id} className={`l${r.max}`}>
                  <span className="nw-r-n">{r.n}</span>
                  <span className="nw-r-l">{r.label}</span>
                  <span className="nw-r-m">
                    {r.max ? `top L${r.max}` : "quiet"}
                  </span>
                </li>
              ))}
            </ul>
            {topics.length > 0 && (
              <p className="nw-topics small">
                {topics.map((t) => (
                  <span key={t.id}>
                    {t.label} <b>{t.n}</b>
                  </span>
                ))}
              </p>
            )}
          </>
        )}
        {d && top.length === 0 && (
          <p className="muted">Nothing important in the last 24 hours.</p>
        )}
        {d && top.length > 0 && (
          <ul className="nw-list">
            {top.map((s) => (
              <Item key={s.id} s={s} d={d} now={now} short />
            ))}
          </ul>
        )}
        {onMore && (
          <button className="link" onClick={onMore}>
            All news →
          </button>
        )}
      </section>
    );
  }

  const savedView = f.view === "saved";
  const isNarrowed = d ? narrowed(f, d.prefs.minLevel) || words.length > 0 : false;

  return (
    <section className="card nw">
      <div className="nw-head">
        <h2>News</h2>
        {d && (
          <span
            className={`nw-threat l${th.lvl}`}
            title="Highest level in the last 6 hours"
          >
            LVL {th.lvl} · {th.rising ? "Escalating" : STATE[th.lvl]}
          </span>
        )}
        <span className="muted small">
          {d?.updatedAt
            ? `Updated ${ago(Date.parse(d.updatedAt), now)}`
            : "Not read yet"}
          {d && d.aiPending > 0 ? ` · AI is rating ${d.aiPending} new` : ""}
        </span>
        <button className="btn ghost" onClick={refresh} disabled={busy}>
          {busy ? "Reading…" : "Refresh"}
        </button>
        <button className="btn ghost" onClick={() => openSettings("news")}>
          Levels &amp; sources
        </button>
      </div>
      {err && <p className="muted">{err}</p>}
      {!d && !err && (
        <p className="muted">
          Reading 10 outlets… the first time takes a few seconds.
        </p>
      )}

      {d && alert && alert.id !== dismissed && (
        <div className={`nw-alert l${alert.level}`} role="status">
          <b>Alert · LVL {alert.level}</b>
          <a href={alert.link} target="_blank" rel="noopener noreferrer">
            {alert.title}
          </a>
          <span className="small muted">
            {d.sources.find((x) => x.id === alert.source)?.name} ·{" "}
            {ago(alert.published, now)}
          </span>
          <button
            className="x"
            aria-label="Put this alert away"
            onClick={() => {
              setDismissed(alert.id);
              try {
                localStorage.setItem("oos-news-alert-off", alert.id);
              } catch {}
            }}
          >
            ×
          </button>
        </div>
      )}

      {d && (
        <>
          <div className="nw-top">
            <Seg value={f.view} className="nw-view" role="group" aria-label="Show">
              {(
                [
                  { id: "all", name: "All", n: null },
                  ...(since != null
                    ? [{ id: "new", name: "New", n: facets.fresh }]
                    : []),
                  { id: "saved", name: "Saved", n: savedList.length },
                ] as { id: NewsFilters["view"]; name: string; n: number | null }[]
              ).map((v) => (
                <button
                  key={v.id}
                  className={f.view === v.id ? "on" : ""}
                  aria-pressed={f.view === v.id}
                  onClick={() => set({ view: v.id })}
                  title={
                    v.id === "new"
                      ? `First read since your last visit${since ? `, ${ago(since, now)}` : ""}`
                      : undefined
                  }
                >
                  {v.name}
                  {v.n != null && <small>{v.n}</small>}
                </button>
              ))}
            </Seg>
            <input
              className="nw-q"
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setShown(40);
              }}
              placeholder={savedView ? "Search saved" : "Search headlines"}
              aria-label={savedView ? "Search saved" : "Search headlines"}
            />
          </div>

          {!savedView && (
            <>
              <div className="nw-filters">
                <Seg
                  value={String(min)}
                  className="nw-lv"
                  role="group"
                  aria-label="Lowest level shown"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      className={min === n ? "on" : ""}
                      aria-pressed={min === n}
                      onClick={() => set({ min: n })}
                      title={d.levels.find((l) => l.level === n)?.meaning}
                    >
                      {n < 5 ? `${n}+` : "5"} <small>{facets.level[n - 1]}</small>
                    </button>
                  ))}
                </Seg>
                <select
                  aria-label="Time"
                  value={f.hours}
                  onChange={(e) => set({ hours: Number(e.target.value) })}
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      Last {HOUR_LABEL[h]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Sort"
                  value={f.sort}
                  onChange={(e) =>
                    set({ sort: e.target.value as NewsFilters["sort"] })
                  }
                >
                  <option value="level">Most important</option>
                  <option value="new">Newest</option>
                </select>
                <label className="check nw-tidy">
                  <input
                    type="checkbox"
                    checked={f.tidy}
                    onChange={(e) => set({ tidy: e.target.checked })}
                  />{" "}
                  Hide irrelevant
                </label>
              </div>
              <ChipRow
                label="Where"
                value={f.region}
                onPick={(region) => set({ region })}
                items={[
                  { id: "all" as const, name: "Everywhere" },
                  ...d.regions.map((r) => ({
                    id: r.id,
                    name: r.label,
                    n: facets.region.get(r.id) ?? 0,
                  })),
                ]}
              />
              <ChipRow
                label="Topic"
                value={f.topic}
                onPick={(topic) => set({ topic })}
                items={[
                  { id: "all" as const, name: "All" },
                  ...d.topics
                    .filter((t) => !d.prefs.topicsOff.includes(t.id))
                    .map((t) => ({
                      id: t.id,
                      name: t.label,
                      n: facets.topic.get(t.id) ?? 0,
                    }))
                    .filter((t) => t.n > 0 || t.id === f.topic),
                ]}
              />
              <ChipRow
                label="Outlet"
                value={f.source}
                onPick={(source) => set({ source })}
                items={[
                  { id: "all" as const, name: "All", n: facets.sourceAll },
                  ...d.sources
                    .filter((x) => !d.prefs.sourcesOff.includes(x.id))
                    .map((x) => ({
                      id: x.id,
                      name: x.name,
                      n: facets.source.get(x.id) ?? 0,
                    })),
                ]}
              />
            </>
          )}

          <p className="nw-status small muted" role="status">
            {savedView
              ? `${list.length} saved${words.length ? ` matching` : ""}`
              : `Showing ${list.length} of ${facets.total}`}
            {!savedView && isNarrowed && (
              <>
                {" · "}
                <button
                  className="as-link"
                  onClick={() => {
                    set({ ...DEFAULT_FILTERS, min: null });
                    setQ("");
                  }}
                >
                  Reset filters
                </button>
              </>
            )}
            {lastHidden && (
              <>
                {" · Hidden. "}
                <button className="as-link" onClick={() => unhide(lastHidden)}>
                  Undo
                </button>
              </>
            )}
            {!lastHidden && hidden.length > 0 && !savedView && (
              <>
                {` · ${hidden.length} hidden · `}
                <button className="as-link" onClick={() => unhide("all")}>
                  Show again
                </button>
              </>
            )}
            {note && <span className="err"> · {note}</span>}
          </p>

          {list.length === 0 && (
            <p className="muted">
              {savedView
                ? savedList.length
                  ? "No saved story matches."
                  : "Nothing saved yet. Tap ☆ on a story to keep it here; saved stories stay after the feed drops them."
                : d.stories.length === 0
                  ? "No headlines yet. They are read every 10 minutes."
                  : f.view === "new"
                    ? "Nothing new since your last visit."
                    : "Nothing matches. Lower the level, widen the time or reset the filters."}
            </p>
          )}
          <ul className="nw-list">
            {list.slice(0, shown).map(({ s, archived }) => (
              <Item
                key={s.id}
                s={s}
                d={d}
                now={now}
                archived={archived}
                fresh={!savedView && f.view !== "new" && isNew(s, since)}
                read={inSet(readSet, s)}
                saved={inSet(savedSet, s)}
                onOpen={() => open(s)}
                onSave={() => toggleSave(s)}
                onHide={savedView ? undefined : () => hide(s)}
              />
            ))}
          </ul>
          {list.length > shown && (
            <button className="link" onClick={() => setShown(shown + 40)}>
              Show {Math.min(40, list.length - shown)} more of{" "}
              {list.length - shown}
            </button>
          )}
        </>
      )}
    </section>
  );
}
