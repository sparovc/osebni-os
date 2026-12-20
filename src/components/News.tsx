"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  NewsPrefs,
  SourceId,
  Story,
  Topic,
  Region,
} from "@/lib/newsRules";

type Data = {
  stories: Story[];
  moves?: Record<string, { label: string; pct: number | null }>;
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

const fold = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const HOURS = [
  { h: 6, label: "6 h" },
  { h: 24, label: "24 h" },
  { h: 72, label: "3 days" },
];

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
}: {
  s: Story;
  d: Data;
  now: number;
  short?: boolean;
}) {
  const src = (id: SourceId) => d.sources.find((x) => x.id === id)?.name ?? id;
  const lv = d.levels.find((l) => l.level === s.level);
  const region = d.regions.find((r) => r.id === s.region)?.label;
  const moves = s.movers
    .map((m) => ({ sym: m, ...(d.moves?.[m] ?? { label: m, pct: null }) }))
    .slice(0, 3);
  return (
    <li className={`nw-item l${s.level}`}>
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
        </p>
        <a
          className="nw-t"
          href={s.link}
          target="_blank"
          rel="noopener noreferrer"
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
        {!short && <p className="nw-score">Score: {scoreLine(s)}</p>}
      </div>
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
  const [minLevel, setMinLevel] = useState<number | null>(null);
  const [topic, setTopic] = useState<Topic | "all">("all");
  const [region, setRegion] = useState<Region | "all">("all");
  const [source, setSource] = useState<SourceId | "all">("all");
  const [hours, setHours] = useState(24);
  const [sort, setSort] = useState<"level" | "new">("level");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(40);
  const [tidy, setTidy] = useState(true);
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    try {
      setDismissed(localStorage.getItem("oos-news-alert-off"));
    } catch {}
  }, []);
  const polls = useRef(0);

  const load = useCallback(async (refresh = false) => {
    try {
      const j = await call<Data>(`/api/news${refresh ? "?refresh=1" : ""}`);
      setD(j);
      setNow(Date.now());
      setErr("");
      setMinLevel((m) => m ?? j.prefs.minLevel);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  // Settings saved in the drawer come back here.
  useEffect(() => {
    const on = (e: Event) => {
      const j = (e as CustomEvent<Data>).detail;
      setD(j);
      setMinLevel(j.prefs.minLevel);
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

  const inTime = useMemo(
    () =>
      d ? d.stories.filter((s) => s.published > now - hours * 3600e3) : [],
    [d, now, hours],
  );
  const base = useMemo(() => {
    const words = fold(q.trim());
    return inTime.filter(
      (s) =>
        (topic === "all" || s.topic === topic) &&
        (region === "all" || s.region === region) &&
        (source === "all" ||
          s.source === source ||
          s.also.some((a) => a.source === source)) &&
        (!words || fold(`${s.title} ${s.summary}`).includes(words)) &&
        // "Hide irrelevant": what the rules call irrelevant, and level 1.
        (!tidy ||
          (s.level > 1 && !s.reasons.some((r) => r.startsWith("irrelevant")))),
    );
  }, [inTime, topic, region, source, q, tidy]);
  const bySource = useMemo(() => {
    const c = new Map<string, number>();
    for (const s of inTime)
      for (const id of new Set([s.source, ...s.also.map((a) => a.source)]))
        c.set(id, (c.get(id) ?? 0) + 1);
    return c;
  }, [inTime]);
  const min = minLevel ?? 2;
  const list = useMemo(
    () =>
      base
        .filter((s) => s.level >= min)
        .sort((a, b) =>
          sort === "level"
            ? b.level - a.level || b.published - a.published
            : b.published - a.published,
        ),
    [base, min, sort],
  );
  const counts = useMemo(
    () => [1, 2, 3, 4, 5].map((n) => base.filter((s) => s.level >= n).length),
    [base],
  );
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

  if (compact) {
    // Overview of the last 24 hours: level, where it happens, what about, then the top stories.
    const day = d
      ? d.stories.filter((s) => s.published > now - 24 * 3600e3 && s.level >= 3)
      : [];
    const top = [...day]
      .sort((a, b) => b.level - a.level || b.published - a.published)
      .slice(0, 4);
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
          <div className="chips nw-src" role="group" aria-label="Outlet">
            {[
              { id: "all" as const, name: "All" },
              ...d.sources.filter((x) => !d.prefs.sourcesOff.includes(x.id)),
            ].map((x) => (
              <button
                key={x.id}
                className={`chip ${source === x.id ? "on" : ""}`}
                aria-pressed={source === x.id}
                onClick={() => {
                  setSource(x.id);
                  setShown(40);
                }}
              >
                {x.name}
                <small>
                  {x.id === "all" ? inTime.length : (bySource.get(x.id) ?? 0)}
                </small>
              </button>
            ))}
          </div>
          <div className="nw-filters">
            <div
              className="tabs nw-lv"
              role="group"
              aria-label="Lowest level shown"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  className={min === n ? "on" : ""}
                  aria-pressed={min === n}
                  onClick={() => {
                    setMinLevel(n);
                    setShown(40);
                  }}
                  title={d.levels.find((l) => l.level === n)?.meaning}
                >
                  {n < 5 ? `${n}+` : "5"} <small>{counts[n - 1]}</small>
                </button>
              ))}
            </div>
            <select
              aria-label="Topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value as Topic | "all")}
            >
              <option value="all">All topics</option>
              {d.topics
                .filter((t) => !d.prefs.topicsOff.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
            </select>
            <select
              aria-label="Region"
              value={region}
              onChange={(e) => setRegion(e.target.value as Region | "all")}
            >
              <option value="all">Everywhere</option>
              {d.regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Time"
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              {HOURS.map((h) => (
                <option key={h.h} value={h.h}>
                  Last {h.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as "level" | "new")}
            >
              <option value="level">Most important</option>
              <option value="new">Newest</option>
            </select>
            <label className="check nw-tidy">
              <input
                type="checkbox"
                checked={tidy}
                onChange={(e) => setTidy(e.target.checked)}
              />{" "}
              Hide irrelevant
            </label>
            <input
              className="nw-q"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search headlines"
              aria-label="Search headlines"
            />
          </div>

          {list.length === 0 && (
            <p className="muted">
              {d.stories.length === 0
                ? "No headlines yet. They are read every 10 minutes."
                : "Nothing matches. Lower the level or widen the time."}
            </p>
          )}
          <ul className="nw-list">
            {list.slice(0, shown).map((s) => (
              <Item key={s.id} s={s} d={d} now={now} />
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
