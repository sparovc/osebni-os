"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseCommand, ymd } from "@/lib/command";
import type { CalEvent } from "@/lib/calendars";
import { weatherText } from "@/lib/weather";

type Task = { id: string; title: string; date: string | null; time: string | null; done: boolean; created: number };
type Note = { id: string; text: string; created: number };
type Weather = {
  place: string;
  error?: string;
  current?: { temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number };
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
  };
};
type CalData = { calendars: string[]; events: CalEvent[]; errors: string[] };
type Tab = "danes" | "jutri" | "teden";

const uid = () => Math.random().toString(36).slice(2, 10);

function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setValue(JSON.parse(raw));
    } catch {}
    loaded.current = true;
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value]);
  return [value, setValue] as const;
}

const CAL_COLORS = ["#2433ff", "#ff4fa3", "#16a34a", "#f59e0b", "#7c3aed"];

const timeFmt = new Intl.DateTimeFormat("sl-SI", { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("sl-SI", { weekday: "long", day: "numeric", month: "long" });
const shortDayFmt = new Intl.DateTimeFormat("sl-SI", { weekday: "short", day: "numeric", month: "numeric" });

/** Local calendar day (YYYY-MM-DD) of an event start. */
function eventDay(e: CalEvent) {
  return e.allDay ? e.start : ymd(new Date(e.start));
}
function eventCovers(e: CalEvent, day: string) {
  if (!e.allDay) return eventDay(e) === day;
  const end = e.end ?? e.start;
  return e.start <= day && (day < end || (end === e.start && day === e.start));
}
function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return ymd(new Date(y, m - 1, d + n));
}
function dayLabel(day: string, today: string) {
  if (day === today) return "Danes";
  if (day === addDays(today, 1)) return "Jutri";
  const [y, m, d] = day.split("-").map(Number);
  return shortDayFmt.format(new Date(y, m - 1, d));
}

function dogodki(n: number) {
  const m = n % 100;
  if (m === 1) return `${n === 1 ? "en" : n} dogodek`;
  if (m === 2) return `${n} dogodka`;
  if (m === 3 || m === 4) return `${n} dogodki`;
  return `${n} dogodkov`;
}

export default function Dashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [cal, setCal] = useState<CalData | null>(null);
  const [calErr, setCalErr] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [tasks, setTasks] = useStored<Task[]>("oos.tasks", []);
  const [notes, setNotes] = useStored<Note[]>("oos.notes", []);
  const [tab, setTab] = useState<Tab>("danes");
  const [cmd, setCmd] = useState("");
  const [flash, setFlash] = useState("");
  const [lastRemoved, setLastRemoved] = useState<{ type: "task"; item: Task } | { type: "note"; item: Note } | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const loadCal = useCallback(async () => {
    try {
      const r = await fetch("/api/calendar");
      if (!r.ok) throw new Error();
      setCal(await r.json());
      setCalErr(false);
    } catch {
      setCalErr(true);
    }
  }, []);

  useEffect(() => {
    loadCal();
    fetch("/api/weather")
      .then((r) => r.json())
      .then(setWeather)
      .catch(() => setWeather({ place: "", error: "ni povezave" }));
    const t = setInterval(loadCal, 10 * 60_000);
    return () => clearInterval(t);
  }, [loadCal]);

  const today = now ? ymd(now) : "";
  const tomorrow = today ? addDays(today, 1) : "";
  const calIndex = useMemo(() => new Map((cal?.calendars ?? []).map((c, i) => [c, i])), [cal]);

  const days = useMemo(() => {
    if (!today) return [] as string[];
    if (tab === "danes") return [today];
    if (tab === "jutri") return [tomorrow];
    return Array.from({ length: 7 }, (_, i) => addDays(today, i));
  }, [tab, today, tomorrow]);

  type Item =
    | { kind: "event"; key: string; sort: string; e: CalEvent }
    | { kind: "task"; key: string; sort: string; t: Task };

  const agenda = useMemo(() => {
    return days.map((day) => {
      const items: Item[] = [];
      for (const e of cal?.events ?? []) {
        if (eventCovers(e, day)) items.push({ kind: "event", key: e.id, sort: e.allDay ? "00:00" : timeFmt.format(new Date(e.start)), e });
      }
      for (const t of tasks) {
        if (t.date === day) items.push({ kind: "task", key: t.id, sort: t.time ?? "23:59", t });
      }
      items.sort((a, b) => a.sort.localeCompare(b.sort));
      return { day, items };
    });
  }, [days, cal, tasks]);

  const open = tasks.filter((t) => !t.done && (!t.date || t.date <= today));
  const overdue = open.filter((t) => t.date && t.date < today);

  const briefing = useMemo(() => {
    if (!now) return "";
    const todays = (cal?.events ?? []).filter((e) => eventCovers(e, today));
    const upcoming = todays
      .filter((e) => !e.allDay && new Date(e.end ?? e.start) > now)
      .sort((a, b) => a.start.localeCompare(b.start));
    const parts: string[] = [];
    if (!todays.length) parts.push("Danes v koledarju nimaš ničesar.");
    else if (upcoming.length)
      parts.push(
        `Danes ${dogodki(todays.length)}, naslednji ob ${timeFmt.format(new Date(upcoming[0].start))}: ${upcoming[0].title}.`,
      );
    else parts.push("Današnji dogodki so mimo.");
    if (open.length) parts.push(`Odprte naloge: ${open.length}${overdue.length ? `, od tega ${overdue.length} zamujenih` : ""}.`);
    if (weather?.current) {
      const p = weather.daily?.precipitation_probability_max?.[0] ?? 0;
      parts.push(
        `Zunaj ${Math.round(weather.current.temperature_2m)} °C, ${weatherText(weather.current.weather_code)}${p >= 50 ? `, verjetnost padavin ${p} %, vzemi dežnik` : ""}.`,
      );
    }
    return parts.join(" ");
  }, [now, cal, today, open.length, overdue.length, weather]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = parseCommand(cmd);
    if (p.kind === "empty") {
      setFlash("Napiši npr. »jutri 10:00 kolokvij« ali »z: ideja«.");
      return;
    }
    if (p.kind === "note") {
      setNotes((n) => [{ id: uid(), text: p.text, created: Date.now() }, ...n]);
      setFlash("Zapisek shranjen.");
    } else {
      setTasks((t) => [...t, { id: uid(), title: p.title, date: p.date, time: p.time, done: false, created: Date.now() }]);
      setFlash(p.date ? `Dodano: ${p.title}, ${dayLabel(p.date, today).toLowerCase()}${p.time ? ` ob ${p.time}` : ""}.` : `Dodana naloga: ${p.title}.`);
      if (p.date === tomorrow) setTab("jutri");
      else if (p.date && p.date !== today) setTab("teden");
    }
    setCmd("");
  }

  function toggle(id: string) {
    setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }
  function removeTask(t: Task) {
    setTasks((ts) => ts.filter((x) => x.id !== t.id));
    setLastRemoved({ type: "task", item: t });
  }
  function removeNote(n: Note) {
    setNotes((ns) => ns.filter((x) => x.id !== n.id));
    setLastRemoved({ type: "note", item: n });
  }
  function undo() {
    if (!lastRemoved) return;
    if (lastRemoved.type === "task") setTasks((ts) => [...ts, lastRemoved.item]);
    else setNotes((ns) => [lastRemoved.item, ...ns]);
    setLastRemoved(null);
  }

  const w = weather;
  return (
    <div className="app">
      <header className="top">
        <div>
          <div className="clock">{now ? timeFmt.format(now) : "--:--"}</div>
          <div className="date">{now ? dayFmt.format(now) : ""}</div>
        </div>
        <div className="wx" aria-live="polite">
          {w?.current ? (
            <>
              <div className="wx-t">{Math.round(w.current.temperature_2m)}°</div>
              <div className="wx-d">
                {w.place}
                <br />
                {weatherText(w.current.weather_code)}, občutek {Math.round(w.current.apparent_temperature)}°
              </div>
            </>
          ) : (
            <div className="wx-d">{w?.error ? "Vreme ni dosegljivo" : "Nalagam vreme…"}</div>
          )}
        </div>
      </header>

      <form className="cmd" onSubmit={submit}>
        <span aria-hidden>&gt;</span>
        <input
          id="cmd"
          value={cmd}
          onChange={(e) => {
            setCmd(e.target.value);
            setFlash("");
          }}
          placeholder="jutri 10:00 kolokvij · pet trening · z: ideja"
          aria-label="Ukazna vrstica"
          autoComplete="off"
          enterKeyHint="done"
        />
        <button type="submit">Dodaj</button>
      </form>
      {flash && <p className="flash">{flash}</p>}

      <section className="brief card lime">
        <h2>Briefing</h2>
        <p>{briefing || "…"}</p>
      </section>

      <div className="grid">
        <section className="card agenda">
          <div className="head">
            <h2>Urnik</h2>
            <div className="tabs" role="tablist">
              {(["danes", "jutri", "teden"] as Tab[]).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                  {t === "danes" ? "Danes" : t === "jutri" ? "Jutri" : "7 dni"}
                </button>
              ))}
            </div>
          </div>
          {!cal && !calErr && <p className="muted">Nalagam koledarje…</p>}
          {calErr && (
            <p className="muted">
              Koledarjev ni bilo mogoče naložiti. <button className="link" onClick={loadCal}>Poskusi znova</button>
            </p>
          )}
          {cal && cal.calendars.length === 0 && (
            <p className="muted">Ni povezanih koledarjev. Dodaj spremenljivke CAL_GOOGLE, CAL_APPLE ali CAL_FOV (glej README).</p>
          )}
          {agenda.map(({ day, items }) => (
            <div key={day} className="day">
              {tab === "teden" && <h3>{dayLabel(day, today)}</h3>}
              {items.length === 0 ? (
                <p className="muted small">{tab === "teden" ? "Prosto." : "Nič v koledarju."}</p>
              ) : (
                <ul className="list">
                  {items.map((it) =>
                    it.kind === "event" ? (
                      <li key={it.key} className="ev">
                        <span className="when">{it.e.allDay ? "ves dan" : timeFmt.format(new Date(it.e.start))}</span>
                        <span className="what">
                          {it.e.title}
                          {it.e.location && <small>{it.e.location}</small>}
                        </span>
                        <span className="dot" title={it.e.cal} style={{ background: CAL_COLORS[(calIndex.get(it.e.cal) ?? 0) % CAL_COLORS.length] }}>
                          {it.e.cal}
                        </span>
                      </li>
                    ) : (
                      <li key={it.key} className={`ev task ${it.t.done ? "done" : ""}`}>
                        <span className="when">{it.t.time ?? "—"}</span>
                        <label className="what">
                          <input type="checkbox" checked={it.t.done} onChange={() => toggle(it.t.id)} /> {it.t.title}
                        </label>
                        <span className="dot me">moje</span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </div>
          ))}
          {cal && cal.errors.length > 0 && <p className="err small">Napaka pri: {cal.errors.join(", ")}</p>}
          {cal && cal.calendars.length > 0 && (
            <p className="legend small">
              {cal.calendars.map((c, i) => (
                <span key={c}>
                  <i style={{ background: CAL_COLORS[i % CAL_COLORS.length] }} /> {c}
                </span>
              ))}
            </p>
          )}
        </section>

        <section className="card">
          <h2>Naloge · {open.length} odprtih</h2>
          {tasks.length === 0 && <p className="muted">Nič za narediti. Dodaj nalogo v ukazno vrstico zgoraj.</p>}
          <ul className="list tasks">
            {[...tasks]
              .sort((a, b) => Number(a.done) - Number(b.done) || (a.date ?? "9").localeCompare(b.date ?? "9") || a.created - b.created)
              .map((t) => (
                <li key={t.id} className={t.done ? "done" : t.date && t.date < today ? "late" : ""}>
                  <label>
                    <input type="checkbox" checked={t.done} onChange={() => toggle(t.id)} /> {t.title}
                  </label>
                  {t.date && (
                    <small>
                      {dayLabel(t.date, today)}
                      {t.time ? ` ${t.time}` : ""}
                    </small>
                  )}
                  <button className="x" aria-label={`Izbriši ${t.title}`} onClick={() => removeTask(t)}>
                    ×
                  </button>
                </li>
              ))}
          </ul>
          {tasks.some((t) => t.done) && (
            <button className="link" onClick={() => setTasks((ts) => ts.filter((t) => !t.done))}>
              Počisti opravljene
            </button>
          )}
        </section>

        <section className="card">
          <h2>Zapiski</h2>
          {notes.length === 0 && <p className="muted">Začni z »z:« v ukazni vrstici, npr. »z: ideja za darilo«.</p>}
          <ul className="list notes">
            {notes.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                <button className="x" aria-label="Izbriši zapisek" onClick={() => removeNote(n)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>

        {w?.daily && (
          <section className="card">
            <h2>Vreme · {w.place}</h2>
            <ul className="list fc">
              {w.daily.time.map((d, i) => (
                <li key={d}>
                  <span className="when">{dayLabel(d, today)}</span>
                  <span className="what">{weatherText(w.daily!.weather_code[i])}</span>
                  <span>
                    {Math.round(w.daily!.temperature_2m_min[i])}° / <b>{Math.round(w.daily!.temperature_2m_max[i])}°</b>
                    <small> {w.daily!.precipitation_probability_max[i] ?? 0} %</small>
                  </span>
                </li>
              ))}
            </ul>
            <p className="small muted">Vir: Open-Meteo</p>
          </section>
        )}
      </div>

      {lastRemoved && (
        <div className="toast" role="status">
          Izbrisano. <button onClick={undo}>Razveljavi</button>
          <button className="x" aria-label="Zapri" onClick={() => setLastRemoved(null)}>
            ×
          </button>
        </div>
      )}
      <footer className="foot small muted">Naloge in zapiski so za zdaj shranjeni v tem brskalniku.</footer>
    </div>
  );
}
