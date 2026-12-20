"use client";

import { useEffect, useMemo, useState } from "react";
import type { CalEvent } from "@/lib/calendars";
import { DEFAULT_DAY_HOURS, daysInMonth, workMonth } from "@/lib/work";

const monthName = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
});
const shortMonth = new Intl.DateTimeFormat("en-GB", { month: "long" });
const eur = (v: number) =>
  `${v.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const hrs = (v: number) =>
  `${v.toLocaleString("en-GB", { maximumFractionDigits: 1 })} h`;
const shift = (m: string, by: number) => {
  const d = new Date(`${m}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};
const asDate = (m: string) => new Date(`${m}-15T12:00:00`);
const dayName = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});
const num = (t: string) => Number(t.trim().replace(",", "."));

async function eventsOf(month: string): Promise<CalEvent[]> {
  const r = await fetch(
    `/api/calendar?from=${month}-01&days=${daysInMonth(month)}`,
  );
  if (!r.ok) throw new Error("Couldn't load the calendar.");
  return (await r.json()).events as CalEvent[];
}

/** How dark a work day is: by hours, one hue (pink), light to dark. */
const shade = (h: number) =>
  h <= 0 ? 30 : h <= 4 ? 40 : h <= 6 ? 60 : h <= 8 ? 80 : 100;

/**
 * A small month calendar under the week view: days with "work" events filled in, then the days and
 * hours worked, the change from the month before and the pay at the user's hourly rate.
 */
export default function WorkMonth({
  today,
  refreshKey,
}: {
  today: string;
  refreshKey?: number;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [ev, setEv] = useState<{
    month: string;
    cur: CalEvent[];
    prev: CalEvent[];
  } | null>(null);
  const [err, setErr] = useState("");
  const [rate, setRate] = useState<number | null>(null);
  const [rateText, setRateText] = useState("");
  const [dayHours, setDayHours] = useState<number | null>(null);
  const [dayText, setDayText] = useState("");
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [selText, setSelText] = useState("");
  const [msg, setMsg] = useState("");
  const [selMsg, setSelMsg] = useState("");
  const per = dayHours ?? DEFAULT_DAY_HOURS;

  useEffect(() => {
    let off = false;
    fetch(`/api/work?month=${month}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j || off) return;
        setRate(j.rate);
        setRateText((t) => t || (j.rate == null ? "" : String(j.rate)));
        setDayHours(j.dayHours);
        setDayText((t) => t || (j.dayHours == null ? "" : String(j.dayHours)));
        setOverrides((o) => ({ ...o, ...j.overrides }));
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [month]);

  useEffect(() => {
    let off = false;
    const before = shift(month, -1);
    setErr("");
    Promise.all([eventsOf(month), eventsOf(before)])
      .then(([a, b]) => {
        if (!off) setEv({ month, cur: a, prev: b });
      })
      .catch((e) => !off && setErr((e as Error).message));
    return () => {
      off = true;
    };
  }, [month, refreshKey]);

  const { cur, prev } = useMemo(() => {
    if (!ev || ev.month !== month) return { cur: null, prev: null };
    const now = new Date();
    const o = { dayHours, overrides };
    return {
      cur: workMonth(ev.cur, month, now, o),
      prev: workMonth(ev.prev, shift(month, -1), now, o),
    };
  }, [ev, month, dayHours, overrides]);

  const cells = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const first = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
    const n = daysInMonth(month);
    const byDay = new Map((cur?.days ?? []).map((d) => [d.day, d]));
    return [
      ...Array.from({ length: first }, () => null),
      ...Array.from({ length: n }, (_, i) => {
        const day = `${month}-${String(i + 1).padStart(2, "0")}`;
        return { day, n: i + 1, work: byDay.get(day) ?? null };
      }),
    ];
  }, [month, cur]);

  async function saveRate(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    try {
      const r = await fetch("/api/work", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rate: rateText.trim() || null,
          dayHours: dayText.trim() || null,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't save.");
      setRate(j.rate);
      setDayHours(j.dayHours);
      setMsg("Saved.");
    } catch (x) {
      setMsg((x as Error).message);
    }
  }

  function pick(day: string) {
    if (sel === day) return setSel(null);
    setSel(day);
    setSelMsg("");
    const w = cur?.days.find((d) => d.day === day);
    setSelText(String(overrides[day] ?? w?.hours ?? per));
  }

  /** hours: a number (0 = not at work) or null to go back to the usual day. */
  async function saveDay(day: string, hours: number | null) {
    if (hours !== null && !(hours >= 0 && hours <= 24))
      return setSelMsg("Hours must be between 0 and 24.");
    setSelMsg("");
    try {
      const r = await fetch("/api/work", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ day, hours }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't save.");
      setOverrides((o) => {
        const n = { ...o };
        if (j.hours === null) delete n[day];
        else n[day] = j.hours;
        return n;
      });
      setSel(null);
    } catch (x) {
      setSelMsg((x as Error).message);
    }
  }

  const diff = cur && prev ? cur.totalHours - prev.totalHours : null;
  const prevName = shortMonth.format(asDate(shift(month, -1)));

  return (
    <section className="card wm">
      <div className="head">
        <h2>Work · {monthName.format(asDate(month))}</h2>
        <div className="bd-nav">
          <button
            className="btn ghost"
            aria-label="Previous month"
            onClick={() => setMonth(shift(month, -1))}
          >
            ‹
          </button>
          <button
            className="btn ghost"
            aria-label="Next month"
            onClick={() => setMonth(shift(month, 1))}
          >
            ›
          </button>
        </div>
      </div>
      {err && <p className="err small">{err}</p>}
      <div className="wm-body">
        <div>
          <div className="wm-grid" role="grid" aria-label="Days at work">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
              <span key={d} className="wm-dow" aria-hidden>
                {d}
              </span>
            ))}
            {cells.map((c, i) =>
              c ? (
                <button
                  type="button"
                  key={c.day}
                  role="gridcell"
                  aria-selected={sel === c.day}
                  onClick={() => pick(c.day)}
                  className={`wm-day ${c.work ? "on" : ""} ${c.work && shade(c.work.hours) >= 80 ? "deep" : ""} ${c.work?.planned ? "planned" : ""} ${c.work?.changed ? "changed" : ""} ${c.day === today ? "today" : ""} ${sel === c.day ? "sel" : ""}`}
                  style={
                    c.work
                      ? ({
                          "--p": `${shade(c.work.hours)}%`,
                        } as React.CSSProperties)
                      : undefined
                  }
                  title={
                    c.work
                      ? `${c.day}: work, ${hrs(c.work.hours)}${c.work.changed ? " (changed)" : ""}${c.work.planned ? " (planned)" : ""}`
                      : `${c.day}: tap to add a work day`
                  }
                  aria-label={
                    c.work
                      ? `${c.n}: work ${hrs(c.work.hours)}${c.work.planned ? ", planned" : ""}`
                      : String(c.n)
                  }
                >
                  {c.n}
                </button>
              ) : (
                <span key={`e${i}`} aria-hidden />
              ),
            )}
          </div>
          <p className="wm-key small muted" aria-hidden>
            <span
              className="wm-sw"
              style={{ "--p": "40%" } as React.CSSProperties}
            />
            ≤ 4 h
            <span
              className="wm-sw"
              style={{ "--p": "80%" } as React.CSSProperties}
            />
            ≤ 8 h
            <span
              className="wm-sw"
              style={{ "--p": "100%" } as React.CSSProperties}
            />
            more
            <span className="wm-sw planned" />
            planned
          </p>
          {sel && (
            <form
              className="wm-edit"
              onSubmit={(e) => {
                e.preventDefault();
                saveDay(sel, num(selText));
              }}
            >
              <label htmlFor="wm-day-h">
                {dayName.format(new Date(`${sel}T12:00:00`))}
              </label>
              <input
                id="wm-day-h"
                inputMode="decimal"
                value={selText}
                onChange={(e) => setSelText(e.target.value)}
                maxLength={5}
                autoFocus
              />
              <span className="small">h</span>
              <button className="btn">Save</button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => saveDay(sel, 0)}
              >
                Not at work
              </button>
              {sel in overrides && (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => saveDay(sel, null)}
                >
                  Usual ({hrs(per)})
                </button>
              )}
              {selMsg && (
                <span className="small err" role="status">
                  {selMsg}
                </span>
              )}
            </form>
          )}
        </div>
        <dl className="wm-stats">
          <div>
            <dt>Days at work</dt>
            <dd>{cur ? cur.totalDays : "…"}</dd>
          </div>
          <div>
            <dt>Hours</dt>
            <dd>
              {cur ? hrs(cur.totalHours) : "…"}
              {cur && cur.plannedHours > 0 && (
                <small> {hrs(cur.doneHours)} done</small>
              )}
            </dd>
          </div>
          <div>
            <dt>vs {prevName}</dt>
            <dd
              className={
                diff == null ? "" : diff > 0 ? "up" : diff < 0 ? "down" : ""
              }
            >
              {diff == null
                ? "…"
                : `${diff > 0 ? "+" : diff < 0 ? "−" : "±"}${hrs(Math.abs(diff))}`}
              {prev && prev.totalHours > 0 && diff != null && diff !== 0 && (
                <small>
                  {" "}
                  {diff > 0 ? "+" : "−"}
                  {Math.round((Math.abs(diff) / prev.totalHours) * 100)} %
                </small>
              )}
            </dd>
          </div>
          <div>
            <dt>Pay{rate ? ` at ${eur(rate)}/h` : ""}</dt>
            <dd>
              {rate && cur ? eur(cur.totalHours * rate) : "—"}
              {rate && cur && cur.plannedHours > 0 && (
                <small> {eur(cur.doneHours * rate)} so far</small>
              )}
            </dd>
          </div>
        </dl>
      </div>
      <form className="wm-rate" onSubmit={saveRate}>
        <label htmlFor="wm-hours">Hours per work day</label>
        <input
          id="wm-hours"
          inputMode="decimal"
          placeholder={String(DEFAULT_DAY_HOURS)}
          value={dayText}
          onChange={(e) => setDayText(e.target.value)}
          maxLength={5}
        />
        <label htmlFor="wm-rate">Hourly rate (€, gross)</label>
        <input
          id="wm-rate"
          inputMode="decimal"
          placeholder="e.g. 7.50"
          value={rateText}
          onChange={(e) => setRateText(e.target.value)}
          maxLength={8}
        />
        <button className="btn ghost">Save</button>
        {msg && (
          <span className="small muted" role="status">
            {msg}
          </span>
        )}
      </form>
      <p className="small muted">
        Every day with a Work event (your own events of the type Work, and
        calendar events titled e.g. Delo, Služba or Shift) counts as {hrs(per)}.
        Tap a day to change its hours, mark it as not worked or add a day. Pay
        is hours × rate, before tax and fees.
      </p>
    </section>
  );
}
