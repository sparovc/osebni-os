"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { parseCommand, ymd } from "@/lib/command";
import type { CalEvent } from "@/lib/calendars";
import { weatherText } from "@/lib/weather";

type Task = { id: string; title: string; date: string | null; time: string | null; done: boolean; created: number };
type Note = { id: string; text: string; created: number };
type Me = { username: string; name: string; place: string };
type Weather = {
  place: string;
  error?: string;
  current?: { temperature_2m: number; apparent_temperature: number; weather_code: number };
  daily?: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
  };
};
type CalData = { calendars: { name: string; color: string }[]; events: CalEvent[]; errors: string[] };
type Tab = "danes" | "jutri" | "teden";
type Draft = { id?: string; title: string; day: string; startTime: string; endTime: string; place: string };

async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (r.status === 401) {
    location.href = "/prijava";
    throw new Error("Prijava potrebna");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Napaka.");
  return j as T;
}

const timeFmt = new Intl.DateTimeFormat("sl-SI", { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("sl-SI", { weekday: "long", day: "numeric", month: "long" });
const shortDayFmt = new Intl.DateTimeFormat("sl-SI", { weekday: "short", day: "numeric", month: "numeric" });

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

/** Tasks and notes kept in the browser by the first version are moved to the account once. */
let importing: Promise<void> | null = null;
function importOldBrowserData() {
  importing ??= (async () => {
    let t: string | null = null;
    let n: string | null = null;
    try {
      t = localStorage.getItem("oos.tasks");
      n = localStorage.getItem("oos.notes");
      // Taken out first, so a second tab or a re-render cannot import them twice.
      localStorage.removeItem("oos.tasks");
      localStorage.removeItem("oos.notes");
    } catch {
      return;
    }
    try {
      const tasks = t ? JSON.parse(t) : [];
      if (Array.isArray(tasks) && tasks.length) await api("/api/tasks", "POST", { tasks });
      t = null;
      const notes = n ? JSON.parse(n) : [];
      if (Array.isArray(notes) && notes.length) await api("/api/notes", "POST", { notes: [...notes].reverse() });
      n = null;
    } catch {
      try {
        if (t) localStorage.setItem("oos.tasks", t);
        if (n) localStorage.setItem("oos.notes", n);
      } catch {}
    }
  })();
  return importing;
}

export default function Dashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [cal, setCal] = useState<CalData | null>(null);
  const [calErr, setCalErr] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [tab, setTab] = useState<Tab>("danes");
  const [cmd, setCmd] = useState("");
  const [flash, setFlash] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [aiBrief, setAiBrief] = useState<{ text: string; ai: boolean } | null>(null);
  const [briefBusy, setBriefBusy] = useState(false);
  const [undoItem, setUndoItem] = useState<{ type: "task"; item: Task } | { type: "note"; item: Note } | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const loadCal = useCallback(async () => {
    try {
      setCal(await api<CalData>("/api/calendar"));
      setCalErr(false);
    } catch {
      setCalErr(true);
    }
  }, []);

  useEffect(() => {
    (async () => {
      api<Me>("/api/me").then(setMe).catch(() => {});
      await importOldBrowserData();
      api<Task[]>("/api/tasks").then(setTasks).catch(() => {});
      api<Note[]>("/api/notes").then(setNotes).catch(() => {});
    })();
    loadCal();
    api<{ text: string; ai: boolean }>("/api/brief").then(setAiBrief).catch(() => {});
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    api<Weather>("/api/weather").then(setWeather).catch(() => setWeather({ place: "", error: "ni povezave" }));
    const t = setInterval(loadCal, 10 * 60_000);
    return () => clearInterval(t);
  }, [loadCal]);

  const today = now ? ymd(now) : "";
  const tomorrow = today ? addDays(today, 1) : "";

  const days = useMemo(() => {
    if (!today) return [] as string[];
    if (tab === "danes") return [today];
    if (tab === "jutri") return [tomorrow];
    return Array.from({ length: 7 }, (_, i) => addDays(today, i));
  }, [tab, today, tomorrow]);

  type Item = { kind: "event"; key: string; sort: string; e: CalEvent } | { kind: "task"; key: string; sort: string; t: Task };

  const agenda = useMemo(
    () =>
      days.map((day) => {
        const items: Item[] = [];
        for (const e of cal?.events ?? []) {
          if (eventCovers(e, day)) items.push({ kind: "event", key: e.id, sort: e.allDay ? "00:00" : timeFmt.format(new Date(e.start)), e });
        }
        for (const t of tasks) if (t.date === day) items.push({ kind: "task", key: t.id, sort: t.time ?? "23:59", t });
        items.sort((a, b) => a.sort.localeCompare(b.sort));
        return { day, items };
      }),
    [days, cal, tasks],
  );

  const open = tasks.filter((t) => !t.done && (!t.date || t.date <= today));
  const overdue = open.filter((t) => t.date && t.date < today);

  const briefing = useMemo(() => {
    if (!now) return "";
    const todays = (cal?.events ?? []).filter((e) => eventCovers(e, today));
    const upcoming = todays.filter((e) => !e.allDay && new Date(e.end ?? e.start) > now).sort((a, b) => a.start.localeCompare(b.start));
    const parts: string[] = [];
    if (me?.name) parts.push(`${now.getHours() < 10 ? "Dobro jutro" : now.getHours() < 18 ? "Živjo" : "Dober večer"}, ${me.name}.`);
    if (!todays.length) parts.push("Danes v koledarju nimaš ničesar.");
    else if (upcoming.length)
      parts.push(`Danes ${dogodki(todays.length)}, naslednji ob ${timeFmt.format(new Date(upcoming[0].start))}: ${upcoming[0].title}.`);
    else parts.push("Današnji dogodki so mimo.");
    if (open.length) parts.push(`Odprte naloge: ${open.length}${overdue.length ? `, od tega ${overdue.length} zamujenih` : ""}.`);
    if (weather?.current) {
      const p = weather.daily?.precipitation_probability_max?.[0] ?? 0;
      parts.push(`Zunaj ${Math.round(weather.current.temperature_2m)} °C, ${weatherText(weather.current.weather_code)}${p >= 50 ? `, verjetnost padavin ${p} %, vzemi dežnik` : ""}.`);
    }
    return parts.join(" ");
  }, [now, me, cal, today, open.length, overdue.length, weather]);

  async function refreshBrief() {
    setBriefBusy(true);
    try {
      setAiBrief(await api<{ text: string; ai: boolean }>("/api/brief", "POST"));
    } catch {}
    setBriefBusy(false);
  }

  function showFor(date: string | null) {
    if (date === tomorrow) setTab("jutri");
    else if (date && date !== today) setTab("teden");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = parseCommand(cmd);
    try {
      if (p.kind === "empty") {
        setFlash("Napiši npr. »jutri 10:00 kolokvij«, »kupi mleko« ali »z: ideja«.");
        return;
      }
      if (p.kind === "note") {
        const n = await api<Note>("/api/notes", "POST", { text: p.text });
        setNotes((l) => [n, ...l]);
        setFlash("Zapisek shranjen.");
      } else if (p.kind === "event") {
        const ev = await api<CalEvent>("/api/events", "POST", { title: p.title, day: p.date, startTime: p.start, endTime: p.end });
        setCal((c) => (c ? { ...c, events: [...c.events, ev].sort((a, b) => a.start.localeCompare(b.start)) } : c));
        setFlash(`Dogodek: ${p.title}, ${dayLabel(p.date, today).toLowerCase()} ${p.start}–${p.end}.`);
        showFor(p.date);
      } else {
        const t = await api<Task>("/api/tasks", "POST", { title: p.title, date: p.date });
        setTasks((l) => [...l, t]);
        setFlash(p.date ? `Naloga: ${p.title}, ${dayLabel(p.date, today).toLowerCase()}.` : `Naloga: ${p.title}.`);
        showFor(p.date);
      }
      setCmd("");
    } catch (err) {
      setFlash((err as Error).message);
    }
  }

  async function toggle(t: Task) {
    setTasks((l) => l.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)));
    api(`/api/tasks/${t.id}`, "PATCH", { done: !t.done }).catch(() =>
      setTasks((l) => l.map((x) => (x.id === t.id ? { ...x, done: t.done } : x))),
    );
  }
  async function removeTask(t: Task) {
    setTasks((l) => l.filter((x) => x.id !== t.id));
    await api(`/api/tasks/${t.id}`, "DELETE").catch(() => {});
    setUndoItem({ type: "task", item: t });
  }
  async function clearDone() {
    const done = tasks.filter((t) => t.done);
    setTasks((l) => l.filter((t) => !t.done));
    await Promise.all(done.map((t) => api(`/api/tasks/${t.id}`, "DELETE").catch(() => {})));
  }
  async function removeNote(n: Note) {
    setNotes((l) => l.filter((x) => x.id !== n.id));
    await api(`/api/notes/${n.id}`, "DELETE").catch(() => {});
    setUndoItem({ type: "note", item: n });
  }
  async function undo() {
    const u = undoItem;
    setUndoItem(null);
    if (!u) return;
    if (u.type === "task") {
      const [t] = await api<Task[]>("/api/tasks", "POST", { tasks: [u.item] });
      if (t) setTasks((l) => [...l, t]);
    } else {
      const [n] = await api<Note[]>("/api/notes", "POST", { notes: [u.item] });
      if (n) setNotes((l) => [n, ...l]);
    }
  }

  function newEvent(day?: string) {
    setDraftErr("");
    setDraft({ title: "", day: day || today, startTime: "", endTime: "", place: "" });
  }
  function editEvent(e: CalEvent) {
    if (!e.own) return;
    setDraftErr("");
    setDraft({ id: e.own.id, title: e.title, day: e.own.day, startTime: e.own.startTime ?? "", endTime: e.own.endTime ?? "", place: e.location ?? "" });
  }
  async function saveDraft(ev: React.FormEvent) {
    ev.preventDefault();
    if (!draft) return;
    try {
      const saved = await api<CalEvent>(draft.id ? `/api/events/${draft.id}` : "/api/events", draft.id ? "PATCH" : "POST", draft);
      setCal((c) =>
        c ? { ...c, events: [...c.events.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.start.localeCompare(b.start)) } : c,
      );
      showFor(draft.day);
      setDraft(null);
    } catch (err) {
      setDraftErr((err as Error).message);
    }
  }
  async function deleteDraft() {
    if (!draft?.id) return;
    try {
      await api(`/api/events/${draft.id}`, "DELETE");
      setCal((c) => (c ? { ...c, events: c.events.filter((x) => x.id !== `own:${draft.id}`) } : c));
      setDraft(null);
    } catch (err) {
      setDraftErr((err as Error).message);
    }
  }

  const w = weather;
  const legend = cal ? [...cal.calendars, ...(cal.events.some((e) => e.own) ? [{ name: "Moje", color: "var(--ink)" }] : [])] : [];
  return (
    <div className="app">
      <header className="top">
        <div>
          <div className="clock">{now ? timeFmt.format(now) : "--:--"}</div>
          <div className="date">{now ? dayFmt.format(now) : ""}</div>
        </div>
        <div className="top-r">
          <Link href="/nastavitve" className="me" aria-label="Nastavitve in profil">
            {me?.name || me?.username || "Profil"} · Nastavitve
          </Link>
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
          placeholder="jutri 10:00 kolokvij · kupi mleko · z: ideja"
          aria-label="Ukazna vrstica"
          autoComplete="off"
          enterKeyHint="done"
        />
        <button type="submit">Dodaj</button>
      </form>
      {flash && <p className="flash" role="status">{flash}</p>}

      <section className="brief card lime">
        <div className="head">
          <h2>
            Briefing
            {aiBrief?.ai && <span className="ai" title="Napisal AI (Groq) iz tvojega koledarja, nalog in vremena">AI</span>}
          </h2>
          <button className="re" onClick={refreshBrief} disabled={briefBusy} aria-label="Napiši briefing znova">
            {briefBusy ? "Pišem…" : "Osveži"}
          </button>
        </div>
        <p>{aiBrief?.text || briefing || "…"}</p>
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
            <p className="muted">
              Ni povezanih koledarjev. <Link href="/nastavitve">Poveži Google, Apple ali šolski koledar</Link>.
            </p>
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
                        {it.e.own ? (
                          <button className="what as-link" onClick={() => editEvent(it.e)}>
                            {it.e.title}
                            {it.e.location && <small>{it.e.location}</small>}
                          </button>
                        ) : (
                          <span className="what">
                            {it.e.title}
                            {it.e.location && <small>{it.e.location}</small>}
                          </span>
                        )}
                        <span className={`dot ${it.e.own ? "me" : ""}`} style={it.e.own ? undefined : { background: it.e.color }}>
                          {it.e.cal}
                        </span>
                      </li>
                    ) : (
                      <li key={it.key} className={`ev task ${it.t.done ? "done" : ""}`}>
                        <span className="when">—</span>
                        <label className="what">
                          <input type="checkbox" checked={it.t.done} onChange={() => toggle(it.t)} /> {it.t.title}
                        </label>
                        <span className="dot me">naloga</span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </div>
          ))}
          <button className="btn add" onClick={() => newEvent(tab === "jutri" ? tomorrow : today)}>+ Dogodek</button>
          {cal && cal.errors.length > 0 && <p className="err small">Napaka pri: {cal.errors.join(", ")}</p>}
          {legend.length > 0 && (
            <p className="legend small">
              {legend.map((c) => (
                <span key={c.name}>
                  <i style={{ background: c.color }} /> {c.name}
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
                    <input type="checkbox" checked={t.done} onChange={() => toggle(t)} /> {t.title}
                  </label>
                  {t.date && <small>{dayLabel(t.date, today)}</small>}
                  <button className="x" aria-label={`Izbriši ${t.title}`} onClick={() => removeTask(t)}>×</button>
                </li>
              ))}
          </ul>
          {tasks.some((t) => t.done) && <button className="link" onClick={clearDone}>Počisti opravljene</button>}
        </section>

        <section className="card">
          <h2>Zapiski</h2>
          {notes.length === 0 && <p className="muted">Začni z »z:« v ukazni vrstici, npr. »z: ideja za darilo«.</p>}
          <ul className="list notes">
            {notes.map((n) => (
              <li key={n.id}>
                <span>{n.text}</span>
                <button className="x" aria-label="Izbriši zapisek" onClick={() => removeNote(n)}>×</button>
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

      {draft && (
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ev-h" onClick={(e) => e.target === e.currentTarget && setDraft(null)}>
          <form className="card sheet" onSubmit={saveDraft}>
            <h2 id="ev-h">{draft.id ? "Uredi dogodek" : "Nov dogodek"}</h2>
            <label htmlFor="ev-title">Naslov</label>
            <input id="ev-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={200} autoFocus />
            <label htmlFor="ev-day">Datum</label>
            <input id="ev-day" type="date" value={draft.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })} required />
            <div className="two">
              <div>
                <label htmlFor="ev-start">Začetek</label>
                <input id="ev-start" type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} />
              </div>
              <div>
                <label htmlFor="ev-end">Konec</label>
                <input id="ev-end" type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} disabled={!draft.startTime} />
              </div>
            </div>
            <p className="small muted">Brez časa je dogodek celodneven.</p>
            <label htmlFor="ev-place">Kraj (neobvezno)</label>
            <input id="ev-place" value={draft.place} onChange={(e) => setDraft({ ...draft, place: e.target.value })} maxLength={200} />
            {draftErr && <p className="err" role="alert">{draftErr}</p>}
            <div className="actions">
              {draft.id && <button type="button" className="btn ghost danger" onClick={deleteDraft}>Izbriši</button>}
              <button type="button" className="btn ghost" onClick={() => setDraft(null)}>Prekliči</button>
              <button type="submit" className="btn">Shrani</button>
            </div>
          </form>
        </div>
      )}

      {undoItem && (
        <div className="toast" role="status">
          Izbrisano. <button onClick={undo}>Razveljavi</button>
          <button className="x" aria-label="Zapri" onClick={() => setUndoItem(null)}>×</button>
        </div>
      )}
    </div>
  );
}
