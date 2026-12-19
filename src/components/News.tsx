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

/** One headline: the level as a number and a bar, then the title, outlets, time and why it matters. */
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
  const topic = d.topics.find((t) => t.id === s.topic)?.label;
  const region = d.regions.find((r) => r.id === s.region)?.label;
  return (
    <li className={`nw-item l${s.level}`}>
      <span
        className="nw-lvl"
        title={`Level ${s.level} · ${lv?.name ?? ""}\n${s.reasons.join(", ")}`}
        aria-label={`Level ${s.level}, ${lv?.name ?? ""}`}
      >
        {s.level}
      </span>
      <div className="nw-body">
        <a
          className="nw-t"
          href={s.link}
          target="_blank"
          rel="noopener noreferrer"
        >
          {s.title}
        </a>
        <p className="nw-meta">
          <b>{src(s.source)}</b> · {ago(s.published, now)}
          {!short && (
            <>
              {" "}
              · {topic} · {region}
            </>
          )}
          {s.also.length > 0 && (
            <>
              {" "}
              · also{" "}
              {s.also.map((a, i) => (
                <span key={a.id}>
                  {i > 0 && ", "}
                  <a href={a.link} target="_blank" rel="noopener noreferrer">
                    {src(a.source)}
                  </a>
                </span>
              ))}
            </>
          )}
        </p>
        {!short && s.summary && <p className="nw-sum">{s.summary}</p>}
        {s.why && <p className="nw-why">{s.why}</p>}
      </div>
    </li>
  );
}

/** Settings: levels explained, outlets and topics on or off, boost and hide words, phone alerts. */
function Settings({
  d,
  save,
}: {
  d: Data;
  save: (p: NewsPrefs) => Promise<void>;
}) {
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
      await save({ ...p, boost: words(boost), hide: words(hide) });
      setMsg("Saved.");
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="nw-set">
      <summary>Levels &amp; settings</summary>
      <form onSubmit={submit}>
        <h3 className="bd-h3">How a level is set</h3>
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

        <h3 className="bd-h3">Outlets</h3>
        <div className="chips">
          {d.sources.map((s) => {
            const st = d.status?.[s.id];
            const on = !p.sourcesOff.includes(s.id);
            const failed = st && st.ok === 0 && st.failed > 0;
            return (
              <button
                type="button"
                key={s.id}
                className={`chip ${on ? "on" : ""}`}
                aria-pressed={on}
                onClick={() =>
                  setP({ ...p, sourcesOff: toggle(p.sourcesOff, s.id) })
                }
                title={[
                  s.note,
                  st
                    ? failed
                      ? `Not reachable: ${st.error ?? ""}`
                      : `${st.items} headlines last read`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              >
                {s.name}
                {failed && <span className="nw-warn"> ⚠</span>}
              </button>
            );
          })}
        </div>

        <h3 className="bd-h3">Topics to show</h3>
        <div className="chips">
          {d.topics.map((t) => {
            const on = !p.topicsOff.includes(t.id);
            return (
              <button
                type="button"
                key={t.id}
                className={`chip ${on ? "on" : ""}`}
                aria-pressed={on}
                onClick={() =>
                  setP({ ...p, topicsOff: toggle(p.topicsOff, t.id) })
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="nw-fields">
          <label>
            Words that raise a level
            <input
              value={boost}
              onChange={(e) => setBoost(e.target.value)}
              placeholder="e.g. BMW, ECB, Gorenjska"
              maxLength={600}
            />
          </label>
          <label>
            Words that hide a story
            <input
              value={hide}
              onChange={(e) => setHide(e.target.value)}
              placeholder="e.g. Trump, transfer"
              maxLength={600}
            />
          </label>
          <label>
            Show from level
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
          <label>
            Phone alert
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
              <option value={5}>Breaking (level 5) only</option>
              <option value={4}>Major and breaking (4+)</option>
            </select>
          </label>
        </div>
        <p className="muted small">
          Alerts need notifications on in Settings. At most two a run, each
          story once.
        </p>
        <div className="row-btns">
          <button className="btn" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          {msg && <span className="muted">{msg}</span>}
        </div>
      </form>
    </details>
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
  const [minLevel, setMinLevel] = useState<number | null>(null);
  const [topic, setTopic] = useState<Topic | "all">("all");
  const [region, setRegion] = useState<Region | "all">("all");
  const [source, setSource] = useState<SourceId | "all">("all");
  const [hours, setHours] = useState(24);
  const [sort, setSort] = useState<"level" | "new">("level");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(40);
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

  async function save(p: NewsPrefs) {
    const j = await call<Data>("/api/news", "PUT", p);
    setD(j);
    setMinLevel(j.prefs.minLevel);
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
        (!words || fold(`${s.title} ${s.summary}`).includes(words)),
    );
  }, [inTime, topic, region, source, q]);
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
  const breaking = useMemo(
    () =>
      d
        ? d.stories
            .filter((s) => s.level >= 5 && s.published > now - 12 * 3600e3)
            .slice(0, 3)
        : [],
    [d, now],
  );

  if (compact) {
    const top = d
      ? d.stories
          .filter((s) => s.level >= 3 && s.published > now - 24 * 3600e3)
          .sort((a, b) => b.level - a.level || b.published - a.published)
          .slice(0, 4)
      : [];
    return (
      <section className="card nw nw-compact">
        <h2>News</h2>
        {!d && !err && <p className="muted">Reading the news…</p>}
        {err && <p className="muted">{err}</p>}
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
        <span className="muted small">
          {d?.updatedAt
            ? `Updated ${ago(Date.parse(d.updatedAt), now)}`
            : "Not read yet"}
          {d && d.aiPending > 0 ? ` · AI is rating ${d.aiPending} new` : ""}
        </span>
        <button className="btn ghost" onClick={refresh} disabled={busy}>
          {busy ? "Reading…" : "Refresh"}
        </button>
      </div>
      {err && <p className="muted">{err}</p>}
      {!d && !err && (
        <p className="muted">
          Reading 10 outlets… the first time takes a few seconds.
        </p>
      )}

      {d && breaking.length > 0 && (
        <div className="nw-alert" role="status">
          <b>Breaking</b>
          <ul>
            {breaking.map((s) => (
              <li key={s.id}>
                <a href={s.link} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>{" "}
                <span className="small">
                  · {d.sources.find((x) => x.id === s.source)?.name} ·{" "}
                  {ago(s.published, now)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {d && (
        <>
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
              aria-label="Outlet"
              value={source}
              onChange={(e) => setSource(e.target.value as SourceId | "all")}
            >
              <option value="all">All outlets</option>
              {d.sources
                .filter((s) => !d.prefs.sourcesOff.includes(s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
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
          <Settings d={d} save={save} />
        </>
      )}
    </section>
  );
}
