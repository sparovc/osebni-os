"use client";

import type { CalEvent } from "@/lib/calendars";
import { KIND_META, kindOf } from "@/lib/kinds";
import type { Task } from "./WeekCalendar";

const hm = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** "45 min", "2 h", "1 h 30". */
export function span(min: number) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60}` : `${h} h`;
}

const MIN_FREE = 30; // a gap this long or longer is shown as free time

/**
 * One day as a column of event cards: time from–to, type, place and length, with the free time
 * between them. On today, what is over is dimmed and what is on now is marked.
 */
export default function DayPlan({
  day,
  label,
  events,
  tasks,
  now,
  compact,
  onOpen,
  onToggle,
}: {
  day: string;
  label: string;
  events: CalEvent[];
  tasks: Task[];
  now: Date;
  compact?: boolean;
  onOpen: (e: CalEvent) => void;
  onToggle: (t: Task) => void;
}) {
  const [y, m, d] = day.split("-").map(Number);
  const allDay = events.filter((e) => e.allDay);
  const timed = events
    .filter((e) => !e.allDay)
    .map((e) => {
      const s = new Date(e.start);
      const end = e.end ? new Date(e.end) : new Date(s.getTime() + 3600e3);
      return { e, s, end };
    })
    .sort((a, b) => a.s.getTime() - b.s.getTime());
  const busy = timed.reduce(
    (a, t) => a + (t.end.getTime() - t.s.getTime()) / 60e3,
    0,
  );
  const isToday =
    now.getFullYear() === y && now.getMonth() === m - 1 && now.getDate() === d;

  const rows: React.ReactNode[] = [];
  let lastEnd: Date | null = null;
  for (const t of timed) {
    const from = lastEnd ?? (isToday && now < t.s && !compact ? now : null);
    if (!compact && from) {
      const gap = (t.s.getTime() - from.getTime()) / 60e3;
      if (gap >= MIN_FREE)
        rows.push(
          <li key={`free-${t.e.id}`} className="sp-free">
            {lastEnd
              ? `Free ${span(gap)}`
              : `Free until ${hm.format(t.s)} · ${span(gap)}`}
          </li>,
        );
    }
    const k = kindOf(t.e);
    const meta = KIND_META[k];
    const past = t.end < now;
    const on = t.s <= now && now < t.end;
    rows.push(
      <li
        key={t.e.id}
        className={`sp-ev ${past ? "past" : ""} ${on ? "now" : ""}`}
        style={
          {
            "--k": meta.color,
            "--ki": meta.ink,
          } as React.CSSProperties
        }
      >
        <button
          className="sp-btn"
          onClick={() => onOpen(t.e)}
          title={`${t.e.title} · ${meta.label} · ${t.e.cal}`}
        >
          <span className="sp-time">
            <b>{hm.format(t.s)}</b>
            <small>{hm.format(t.end)}</small>
          </span>
          <span className="sp-what">
            <span className="sp-title">{t.e.title}</span>
            <span className="sp-meta">
              <span className="sp-badge">
                {meta.label.replace(/ \/.*/, "")}
              </span>
              {t.e.location && <span>{t.e.location}</span>}
              <span>{span((t.end.getTime() - t.s.getTime()) / 60e3)}</span>
              {on && <span className="sp-on">now</span>}
            </span>
          </span>
        </button>
      </li>,
    );
    if (!lastEnd || t.end > lastEnd) lastEnd = t.end;
  }

  return (
    <div className={`sp-day ${compact ? "compact" : ""}`}>
      <div className="sp-head">
        <h3>
          {label}
          {!compact && (
            <small> · {dateFmt.format(new Date(y, m - 1, d))}</small>
          )}
        </h3>
        <span className="muted small">
          {timed.length
            ? `${timed.length} event${timed.length === 1 ? "" : "s"} · ${span(busy)} busy`
            : allDay.length
              ? "all-day only"
              : "free"}
        </span>
      </div>
      {allDay.length > 0 && (
        <div className="sp-all">
          {allDay.map((e) => (
            <button
              key={e.id}
              className="sp-chip"
              style={
                {
                  "--k": KIND_META[kindOf(e)].color,
                } as React.CSSProperties
              }
              onClick={() => onOpen(e)}
            >
              {e.title}
            </button>
          ))}
        </div>
      )}
      {rows.length > 0 ? (
        <ul className="sp-list">{rows}</ul>
      ) : (
        !allDay.length && (
          <p className="muted small sp-empty">Nothing scheduled.</p>
        )
      )}
      {tasks.length > 0 && (
        <ul className="sp-tasks">
          {tasks.map((t) => (
            <li key={t.id} className={t.done ? "done" : ""}>
              <label>
                <input
                  type="checkbox"
                  checked={t.done}
                  onChange={() => onToggle(t)}
                />{" "}
                {t.time && <b className="sp-tt">{t.time}</b>}
                {t.title}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
