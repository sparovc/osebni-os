"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CalEvent } from "@/lib/calendars";
import { ymd } from "@/lib/command";
import { KIND_META, kindOf, type KindOrOther } from "@/lib/kinds";
import KindLegend, { kindStyle } from "./KindLegend";
import Seg from "./Seg";

export type Task = { id: string; title: string; date: string | null; time: string | null; done: boolean; created: number; synced?: boolean };
type CalData = { calendars: { name: string; color: string }[]; events: CalEvent[]; errors: string[] };

const HOUR = 44; // px per hour
const SNAP = 15; // minutes

const hmFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const headFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric" });
const dayLongFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const monthLongFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric" });

function parseDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(day: string, n: number) {
  const d = parseDay(day);
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}
export function mondayOf(day: string) {
  const d = parseDay(day);
  return addDays(day, -((d.getDay() + 6) % 7));
}
const toHm = (min: number) => {
  const m = Math.max(0, Math.min(24 * 60 - 1, min));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const dur = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
};
const fromHm = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
function covers(e: CalEvent, day: string) {
  const end = e.end ?? e.start;
  return e.start <= day && (day < end || (end === e.start && day === e.start));
}

type Seg = { e: CalEvent; day: string; top: number; bottom: number; lane: number; lanes: number };

/** Places timed events in day columns; overlapping ones share the width. */
function layout(events: CalEvent[], days: string[]) {
  const out: Seg[] = [];
  for (const day of days) {
    const d0 = parseDay(day).getTime();
    const d1 = parseDay(addDays(day, 1)).getTime();
    const segs: Seg[] = [];
    for (const e of events) {
      if (e.allDay) continue;
      const s = new Date(e.start).getTime();
      const en = e.end ? new Date(e.end).getTime() : s + 3600e3;
      if (en <= d0 || s >= d1) continue;
      const top = Math.max(0, (s - d0) / 60e3);
      const bottom = Math.min(24 * 60, Math.max(top + SNAP, (Math.min(en, d1) - d0) / 60e3));
      segs.push({ e, day, top, bottom, lane: 0, lanes: 1 });
    }
    segs.sort((a, b) => a.top - b.top || b.bottom - a.bottom);
    let cluster: Seg[] = [];
    let clusterEnd = -1;
    const close = () => {
      const n = Math.max(1, ...cluster.map((c) => c.lane + 1));
      for (const c of cluster) c.lanes = n;
      cluster = [];
    };
    for (const s of segs) {
      if (s.top >= clusterEnd) close();
      const laneEnds: number[] = [];
      for (const c of cluster) laneEnds[c.lane] = Math.max(laneEnds[c.lane] ?? 0, c.bottom);
      let lane = 0;
      while (laneEnds[lane] !== undefined && laneEnds[lane] > s.top) lane++;
      s.lane = lane;
      cluster.push(s);
      clusterEnd = Math.max(clusterEnd, s.bottom);
    }
    close();
    out.push(...segs);
  }
  return out;
}

type Drag =
  | { kind: "select"; day: string; a: number; b: number; pointer: string; x: number; y: number; moved: boolean }
  | { kind: "move" | "resize"; e: CalEvent; x: number; y: number; dayShift: number; minShift: number; moved: boolean };

export default function WeekCalendar(props: {
  today: string;
  tasks: Task[];
  refreshKey: number;
  onNew: (d: { day: string; startTime: string; endTime: string }) => void;
  onEdit: (e: CalEvent) => void;
  onMove: (e: CalEvent, day: string, startTime: string, endTime: string) => Promise<void>;
  onToggleTask: (t: Task) => void;
  hidden: KindOrOther[];
  onToggleKind: (k: KindOrOther) => void;
}) {
  const { today, tasks, refreshKey, onNew, onEdit, onMove, onToggleTask, hidden, onToggleKind } = props;
  const [wide, setWide] = useState(true);
  const [anchor, setAnchor] = useState("");
  const [data, setData] = useState<CalData | null>(null);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [nowMin, setNowMin] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const mq = matchMedia("(min-width: 760px)");
    const set = () => setWide(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  const [mode, setMode] = useState<"day" | "week" | "month">("week");
  const n = mode === "month" ? 42 : mode === "day" ? 1 : wide ? 7 : 3;
  const homeFor = useCallback(
    (m: typeof mode) => (m === "month" ? `${today.slice(0, 8)}01` : m === "week" && wide ? mondayOf(today) : today),
    [wide, today],
  );
  const home = () => homeFor(mode);
  function switchMode(m: typeof mode) {
    setMode(m);
    setAnchor(homeFor(m));
  }
  // First load, and when the screen crosses the phone/desktop width.
  useEffect(() => {
    if (today) setAnchor((a) => (a && mode !== "week" ? a : homeFor(mode)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeFor]);

  // In month view the anchor is the 1st; the grid starts on the Monday before it and shows 6 weeks.
  const days = useMemo(() => {
    if (!anchor) return [];
    const first = mode === "month" ? mondayOf(anchor) : anchor;
    return Array.from({ length: n }, (_, i) => addDays(first, i));
  }, [anchor, n, mode]);
  const step = (dir: number) => {
    if (mode !== "month") return setAnchor(addDays(anchor, dir * n));
    const d = parseDay(anchor);
    setAnchor(ymd(new Date(d.getFullYear(), d.getMonth() + dir, 1)));
  };
  function openDay(d: string) {
    setMode("day");
    setAnchor(d);
  }

  const load = useCallback(async () => {
    if (!days.length) return;
    try {
      const r = await fetch(`/api/calendar?from=${days[0]}&days=${days.length}`);
      if (r.status === 401) location.href = "/login";
      if (!r.ok) throw new Error();
      setData(await r.json());
      setErr("");
    } catch {
      setErr("Couldn't load the calendar.");
    }
  }, [days]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNowMin(d.getHours() * 60 + d.getMinutes());
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR - 8;
  }, [mode]);

  const allEvents = useMemo(() => data?.events ?? [], [data]);
  const events = useMemo(() => allEvents.filter((e) => !hidden.includes(kindOf(e))), [allEvents, hidden]);
  const counts = useMemo(() => {
    const c: Partial<Record<KindOrOther, number>> = {};
    for (const e of allEvents) if (days.some((d) => covers(e, d))) c[kindOf(e)] = (c[kindOf(e)] ?? 0) + 1;
    return c;
  }, [allEvents, days]);
  const segs = useMemo(() => layout(events, days), [events, days]);

  /** Per day: number of timed events, busy minutes, and free gaps of 30+ min between them. */
  const stats = useMemo(() => {
    const out: Record<string, { count: number; busy: number; gaps: [number, number][] }> = {};
    for (const d of days) {
      const list = segs.filter((s) => s.day === d).map((s) => [s.top, s.bottom] as [number, number]).sort((a, b) => a[0] - b[0]);
      const merged: [number, number][] = [];
      for (const [a, b] of list) {
        const last = merged[merged.length - 1];
        if (last && a <= last[1]) last[1] = Math.max(last[1], b);
        else merged.push([a, b]);
      }
      const gaps: [number, number][] = [];
      for (let i = 1; i < merged.length; i++) if (merged[i][0] - merged[i - 1][1] >= 30) gaps.push([merged[i - 1][1], merged[i][0]]);
      out[d] = { count: list.length, busy: merged.reduce((t, [a, b]) => t + b - a, 0), gaps };
    }
    return out;
  }, [segs, days]);

  const minuteAt = (clientY: number, day: string) => {
    const col = cols.current[days.indexOf(day)];
    if (!col) return 0;
    const y = clientY - col.getBoundingClientRect().top;
    return Math.max(0, Math.min(24 * 60, Math.round(((y / HOUR) * 60) / SNAP) * SNAP));
  };
  const dayIndexAt = (clientX: number) => {
    let best = 0;
    cols.current.forEach((c, i) => {
      if (c && clientX >= c.getBoundingClientRect().left) best = i;
    });
    return best;
  };

  function downOnColumn(ev: React.PointerEvent<HTMLDivElement>, day: string) {
    if (ev.target !== ev.currentTarget || ev.button !== 0) return;
    const m = minuteAt(ev.clientY, day);
    if (ev.pointerType === "mouse") ev.currentTarget.setPointerCapture(ev.pointerId);
    setDrag({ kind: "select", day, a: m, b: m + SNAP, pointer: ev.pointerType, x: ev.clientX, y: ev.clientY, moved: false });
  }
  function downOnEvent(ev: React.PointerEvent<HTMLElement>, e: CalEvent, kind: "move" | "resize") {
    ev.stopPropagation();
    if (ev.button !== 0) return;
    if (e.own && ev.pointerType === "mouse") ev.currentTarget.setPointerCapture(ev.pointerId);
    setDrag({ kind, e, x: ev.clientX, y: ev.clientY, dayShift: 0, minShift: 0, moved: false });
  }
  function move(ev: React.PointerEvent) {
    if (!drag) return;
    const moved = drag.moved || Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y) > 6;
    if (drag.kind === "select") {
      if (drag.pointer !== "mouse") {
        if (moved) setDrag(null); // a finger moving means scrolling
        return;
      }
      setDrag({ ...drag, b: minuteAt(ev.clientY, drag.day), moved });
    } else {
      if (!drag.e.own || ev.pointerType !== "mouse") return;
      const minShift = Math.round(((ev.clientY - drag.y) / HOUR) * 60 / SNAP) * SNAP;
      const dayShift = drag.kind === "move" ? dayIndexAt(ev.clientX) - days.indexOf(drag.e.own.day) : 0;
      setDrag({ ...drag, minShift, dayShift: days.indexOf(drag.e.own.day) < 0 ? 0 : dayShift, moved });
    }
  }
  async function up() {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === "select") {
      let a = Math.min(d.a, d.b);
      let b = Math.max(d.a, d.b);
      if (!d.moved || b - a < SNAP) {
        a = Math.floor(d.a / 30) * 30;
        b = a + 60;
      }
      onNew({ day: d.day, startTime: toHm(a), endTime: toHm(Math.min(b, 24 * 60 - 1)) });
      return;
    }
    if (!d.moved || !d.e.own) return onEdit(d.e);
    const own = d.e.own;
    if (!own.startTime) return;
    const s0 = fromHm(own.startTime);
    const e0 = own.endTime ? fromHm(own.endTime) : s0 + 60;
    let s = s0, en = e0;
    if (d.kind === "move") {
      s = Math.max(0, Math.min(24 * 60 - SNAP, s0 + d.minShift));
      en = Math.min(24 * 60 - 1, s + (e0 - s0));
    } else {
      en = Math.max(s0 + SNAP, Math.min(24 * 60 - 1, e0 + d.minShift));
    }
    const day = addDays(own.day, d.dayShift);
    if (day === own.day && s === s0 && en === e0) return;
    // Shown at the new place at once; reloaded from the server after saving.
    setData((c) =>
      c
        ? {
            ...c,
            events: c.events.map((x) =>
              x.id === d.e.id
                ? { ...x, start: new Date(parseDay(day).getTime() + s * 60e3).toISOString(), end: new Date(parseDay(day).getTime() + en * 60e3).toISOString() }
                : x,
            ),
          }
        : c,
    );
    try {
      await onMove(d.e, day, toHm(s), toHm(en));
    } finally {
      load();
    }
  }

  const label = !days.length
    ? ""
    : mode === "month"
      ? monthLongFmt.format(parseDay(anchor))
      : days.length === 1
        ? dayLongFmt.format(parseDay(days[0]))
        : `${parseDay(days[0]).getDate()}–${parseDay(days[days.length - 1]).getDate()} ${monthFmt.format(parseDay(days[days.length - 1]))}`;
  const todayIdx = days.indexOf(today);

  return (
    <section className="card wk">
      <div className="head">
        <h2>{label}</h2>
        <div className="wk-nav">
          <button className="btn ghost" aria-label="Previous" onClick={() => step(-1)}>‹</button>
          <button className="btn ghost" onClick={() => setAnchor(home())}>Today</button>
          <button className="btn ghost" aria-label="Next" onClick={() => step(1)}>›</button>
          <Seg value={mode} role="tablist" aria-label="View">
            {(["day", "week", "month"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => switchMode(m)}>
                {m === "day" ? "Day" : m === "month" ? "Month" : wide ? "Week" : "3 days"}
              </button>
            ))}
          </Seg>
        </div>
      </div>
      <p className="small muted wk-hint">
        {mode === "month" ? "Tap a date to open that day. Tap an empty spot to add an all-day event." : wide ? "Drag across the grid to add an event. Drag your own events to move them, or their bottom edge to change the length." : "Tap a time to add an event. Tap your own event to edit it."}
      </p>
      {err && <p className="err small">{err} <button className="link" onClick={load}>Try again</button></p>}
      {data && data.errors.length > 0 && <p className="err small">Problem with: {data.errors.join(", ")}</p>}

      {mode === "month" ? (
        <div className="mo-grid">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
            <div key={w} className="mo-wd">{w}</div>
          ))}
          {days.map((d) => {
            const inMonth = d.slice(0, 7) === anchor.slice(0, 7);
            const items = [
              ...events
                .filter((e) => (e.allDay ? covers(e, d) : ymd(new Date(e.start)) === d))
                .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start)),
            ];
            const dayTasks = tasks.filter((t) => t.date === d && !t.done);
            const shown = items.slice(0, wide ? 3 : 2);
            const more = items.length - shown.length + dayTasks.length;
            return (
              <div
                key={d}
                className={`mo-cell ${inMonth ? "" : "out"} ${d === today ? "on" : ""}`}
                onClick={(ev) => ev.target === ev.currentTarget && onNew({ day: d, startTime: "", endTime: "" })}
              >
                <button className="mo-num" onClick={() => openDay(d)} aria-label={`Open ${d}`}>
                  {parseDay(d).getDate()}
                </button>
                {shown.map((e) => (
                  <button
                    key={e.id}
                    className={`mo-ev ${e.own ? "own" : ""}`}
                    style={{ borderLeftColor: KIND_META[kindOf(e)].color }}
                    title={`${e.title} · ${e.cal}`}
                    onClick={() => onEdit(e)}
                  >
                    {!e.allDay && <b>{hmFmt.format(new Date(e.start))}</b>} {e.title}
                  </button>
                ))}
                {more > 0 && (
                  <button className="mo-more" onClick={() => openDay(d)}>
                    +{more} more
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <>
      <div className="wk-grid" style={{ ["--n" as string]: n }}>
          <div className="wk-corner" />
          {days.map((d) => (
            <div key={d} className={`wk-dh ${d === today ? "on" : ""}`}>
              {headFmt.format(parseDay(d))}
              <small>{stats[d]?.count ? `${stats[d].count} · ${dur(stats[d].busy)}` : "free"}</small>
            </div>
          ))}
          <div className="wk-corner small muted">all day</div>
          {days.map((d) => (
            <div key={d} className="wk-all" onClick={(ev) => ev.target === ev.currentTarget && onNew({ day: d, startTime: "", endTime: "" })}>
              {events.filter((e) => e.allDay && covers(e, d)).map((e) => (
                <button key={e.id} className={`wk-chip ${e.own ? "own" : ""}`} style={kindStyle(e)} title={`${e.title} · ${KIND_META[kindOf(e)].label} · ${e.cal}`} onClick={() => onEdit(e)}>
                  {e.title}
                </button>
              ))}
              {tasks.filter((t) => t.date === d).map((t) => (
                <label key={t.id} className={`wk-chip task ${t.done ? "done" : ""}`}>
                  <input type="checkbox" checked={t.done} onChange={() => onToggleTask(t)} /> {t.title}
                </label>
              ))}
            </div>
          ))}
        </div>
  
        <div className="wk-scroll" ref={scroller}>
          <div className="wk-grid wk-body" style={{ ["--n" as string]: n, height: 24 * HOUR }}>
            <div className="wk-hours">
              {todayIdx >= 0 && <em className="wk-nowlbl" style={{ top: (nowMin / 60) * HOUR }}>{toHm(nowMin)}</em>}
              {Array.from({ length: 24 }, (_, h) => (
                // The "now" label covers the hour label next to it: hide that one instead of overlapping.
                <span key={h} style={{ top: h * HOUR }} className={todayIdx >= 0 && Math.abs(h * 60 - nowMin) < 20 ? "under-now" : undefined}>
                  {h ? `${String(h).padStart(2, "0")}:00` : ""}
                </span>
              ))}
            </div>
            {days.map((d, i) => (
              <div
                key={d}
                ref={(el) => {
                  cols.current[i] = el;
                }}
                className={`wk-col ${d === today ? "on" : ""}`}
                onPointerDown={(ev) => downOnColumn(ev, d)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={() => setDrag(null)}
              >
                {segs.filter((s) => s.day === d).map((s) => {
                  let top = s.top, bottom = s.bottom;
                  let ghosted = false;
                  if (drag && drag.kind !== "select" && drag.e.id === s.e.id && drag.moved) {
                    if (drag.kind === "move") {
                      if (drag.dayShift) ghosted = true;
                      top += drag.minShift;
                      bottom += drag.minShift;
                    } else bottom = Math.max(top + SNAP, bottom + drag.minShift);
                  }
                  const st = new Date(s.e.start);
                  return (
                    <div
                      key={s.e.id}
                      className={`wk-ev ${s.e.own ? "own" : ""} ${ghosted ? "ghost" : ""}`}
                      style={{
                        top: (top / 60) * HOUR,
                        height: Math.max(18, ((bottom - top) / 60) * HOUR - 2),
                        left: `calc(${(s.lane / s.lanes) * 100}% + 2px)`,
                        width: `calc(${100 / s.lanes}% - 4px)`,
                        ...kindStyle(s.e),
                      }}
                      title={`${s.e.title}${s.e.location ? ` · ${s.e.location}` : ""} · ${KIND_META[kindOf(s.e)].label} · ${s.e.cal}`}
                      onPointerDown={(ev) => downOnEvent(ev, s.e, "move")}
                      onPointerMove={move}
                      onPointerUp={up}
                      onPointerCancel={() => setDrag(null)}
                    >
                      <b>{s.e.title}</b>
                      <span>{hmFmt.format(st)}{s.e.location ? ` · ${s.e.location}` : ""}</span>
                      {s.e.own && s.e.own.startTime && <i className="wk-rs" onPointerDown={(ev) => downOnEvent(ev, s.e, "resize")} />}
                    </div>
                  );
                })}
                {drag && drag.kind === "move" && drag.moved && drag.dayShift && drag.e.own && addDays(drag.e.own.day, drag.dayShift) === d && drag.e.own.startTime && (
                  <div
                    className="wk-ev own ghost-target"
                    style={{
                      ...kindStyle(drag.e),
                      top: ((fromHm(drag.e.own.startTime) + drag.minShift) / 60) * HOUR,
                      height: (((drag.e.own.endTime ? fromHm(drag.e.own.endTime) : fromHm(drag.e.own.startTime) + 60) - fromHm(drag.e.own.startTime)) / 60) * HOUR - 2,
                      left: 2,
                      width: "calc(100% - 4px)",
                    }}
                  >
                    <b>{drag.e.title}</b>
                  </div>
                )}
                {drag && drag.kind === "select" && drag.day === d && drag.moved && (
                  <div className="wk-sel" style={{ top: (Math.min(drag.a, drag.b) / 60) * HOUR, height: (Math.abs(drag.b - drag.a) / 60) * HOUR }}>
                    {toHm(Math.min(drag.a, drag.b))}–{toHm(Math.max(drag.a, drag.b))}
                  </div>
                )}
                {stats[d]?.gaps.map(([a, b]) => (
                  <span key={a} className="wk-free" style={{ top: (((a + b) / 2) / 60) * HOUR - 9 }}>{dur(b - a)} free</span>
                ))}
                {i === todayIdx && <div className="wk-now" style={{ top: (nowMin / 60) * HOUR }} />}
              </div>
            ))}
          </div>
        </div>
        </>
      )}
      {data && <KindLegend hidden={hidden} onToggle={onToggleKind} counts={counts} />}
    </section>
  );
}
