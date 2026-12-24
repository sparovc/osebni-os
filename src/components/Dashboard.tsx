"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ymd } from "@/lib/command";
import type { CalEvent } from "@/lib/calendars";
import type { InputItem } from "@/lib/aiParse";
import Spin from "./Spin";
import Outside, {
  TrafficCard,
  WeatherCard,
  type Traffic,
  type Weather,
} from "./Outside";
import { briefTraffic, completeTraffic } from "@/lib/trafficBrowser";
import { useHere } from "@/lib/useHere";
import { useGlide } from "@/lib/useGlide";
import { TabBar } from "./TabBar";
import Markets from "./Markets";
import WhatToWear from "./WhatToWear";
import WardrobeTab from "./Wardrobe";
import FinancePlan from "./FinancePlan";
import Portfolio from "./Portfolio";
import Dca from "./Dca";
import TickerTape from "./TickerTape";
import Budget from "./Budget";
import News from "./News";
import EventReminder from "./EventReminder";
import DayPlan from "./DayPlan";
import WorkMonth from "./WorkMonth";
import SettingsDrawer from "./SettingsDrawer";
import UpdateNotice from "./UpdateNotice";
import Odometer from "./Odometer";
import PointerFx from "./PointerFx";
import Garage from "./Garage";
import Kitchen, { ShoppingCard } from "./Kitchen";
import Meals, { MealsCard } from "./Meals";
import Study, { StudyCard } from "./Study";
import Music, { MusicCard } from "./Music";
import Diy, { DiyCard } from "./Diy";
import Hills, { HillsCard } from "./Hills";
import WeekCalendar, { addDays, mondayOf, type Task } from "./WeekCalendar";
import KindLegend from "./KindLegend";
import {
  KINDS,
  KIND_META,
  kindOf,
  type Kind,
  type KindOrOther,
} from "@/lib/kinds";
import Seg from "./Seg";

type Note = { id: string; text: string; created: number; pinned: boolean };
type Me = { username: string; name: string; place: string };
type CalData = {
  calendars: { name: string; color: string }[];
  events: CalEvent[];
  errors: string[];
};
type Range = "days" | "week";
type View =
  | "today"
  | "calendar"
  | "tasks"
  | "notes"
  | "markets"
  | "news"
  | "outside"
  | "hills"
  | "garage"
  | "kitchen"
  | "wardrobe"
  | "study"
  | "music"
  | "diy";
type Draft = {
  id?: string;
  title: string;
  day: string;
  startTime: string;
  endTime: string;
  place: string;
  kind: Kind;
};
type Pending = { items: (InputItem & { on: boolean })[]; ai: boolean };

const VIEWS: { id: View; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "calendar", label: "Calendar" },
  { id: "tasks", label: "Tasks" },
  { id: "study", label: "Study" },
  { id: "notes", label: "Notes" },
  { id: "markets", label: "Finance" },
  { id: "news", label: "News" },
  { id: "outside", label: "Outside" },
  { id: "hills", label: "Hills" },
  { id: "garage", label: "Garage" },
  { id: "kitchen", label: "Kitchen" },
  { id: "wardrobe", label: "Wardrobe" },
  { id: "music", label: "Music" },
  { id: "diy", label: "DIY" },
];

const FINANCE_PARTS = [
  { id: "portfolio", label: "Portfolio" },
  { id: "budget", label: "Budget" },
  { id: "markets", label: "Markets" },
  { id: "plan", label: "Excel plan" },
];
const KITCHEN_PARTS = [
  { id: "list", label: "Shopping list" },
  { id: "week", label: "Week plan" },
  { id: "recipes", label: "Recipes" },
  { id: "ideas", label: "Ideas" },
  { id: "meals", label: "Student meals" },
];
const WARDROBE_PARTS = [
  { id: "clothes", label: "Clothes" },
  { id: "wishlist", label: "Wishlist" },
];
const MUSIC_PARTS = [
  { id: "listen", label: "Listening" },
  { id: "albums", label: "Albums" },
  { id: "vinyl", label: "Vinyl" },
];
const OUTSIDE_PARTS = [
  { id: "weather", label: "Weather" },
  { id: "traffic", label: "Traffic" },
  { id: "spin", label: "Emergencies" },
];

const HILLS_PARTS = [
  { id: "climbed", label: "Climbed" },
  { id: "wishlist", label: "Wishlist" },
  { id: "trips", label: "Trips" },
  { id: "now", label: "Conditions" },
  { id: "map", label: "Map" },
];

/** Parts of one tab, e.g. Finance → Portfolio, Budget, Markets, Excel plan. */
function SubTabs({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  const ref = useGlide<HTMLDivElement>(value);
  // On a narrow phone the row scrolls sideways: keep the picked part in sight.
  useEffect(() => {
    const box = ref.current;
    const on = box?.querySelector<HTMLElement>("button.on");
    if (box && on && box.scrollWidth > box.clientWidth) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [value, ref]);
  return (
    <div ref={ref} className="subtabs" role="tablist" aria-label={`${label} parts`}>
      <i className="glide" aria-hidden="true" />
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          className={value === t.id ? "on" : ""}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (r.status === 401) {
    location.href = "/login";
    throw new Error("Sign in required");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

const timeFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const shortDayFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

function eventDay(e: CalEvent) {
  return e.allDay ? e.start : ymd(new Date(e.start));
}
function eventCovers(e: CalEvent, day: string) {
  if (!e.allDay) return eventDay(e) === day;
  const end = e.end ?? e.start;
  return e.start <= day && (day < end || (end === e.start && day === e.start));
}
function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  const [y, m, d] = day.split("-").map(Number);
  return shortDayFmt.format(new Date(y, m - 1, d));
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const sortEvents = (l: CalEvent[]) =>
  l.sort((a, b) => a.start.localeCompare(b.start));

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
      if (Array.isArray(tasks) && tasks.length)
        await api("/api/tasks", "POST", { tasks });
      t = null;
      const notes = n ? JSON.parse(n) : [];
      if (Array.isArray(notes) && notes.length)
        await api("/api/notes", "POST", { notes: [...notes].reverse() });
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

function describe(it: InputItem, today: string) {
  if (it.type === "note") return { kind: "Note", text: it.text, when: "" };
  if (it.type === "task")
    return {
      kind: "Task",
      text: it.title,
      when: it.date
        ? `due ${dayLabel(it.date, today).toLowerCase()}`
        : "no date",
    };
  return {
    kind: it.kind ? KIND_META[it.kind].label.split(" ")[0] : "Event",
    text: it.title + (it.place ? ` · ${it.place}` : ""),
    when: `${dayLabel(it.date, today)}${it.start ? ` ${it.start}${it.end ? `–${it.end}` : ""}` : ", all day"}`,
  };
}

export default function Dashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [cal, setCal] = useState<CalData | null>(null);
  const [hiddenKinds, setHiddenKinds] = useState<KindOrOther[]>([]);
  const [calErr, setCalErr] = useState(false);
  const [calKey, setCalKey] = useState(0);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [traffic, setTraffic] = useState<Traffic | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  // Pinned notes first (and on Today), newest first within each.
  const sortedNotes = [...notes].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.created - a.created);
  const pinned = sortedNotes.filter((n) => n.pinned);
  const [view, setView] = useState<View>("today");
  // The tab bar sticks to the top; once it does, it gets compact (a 1 px marker above it leaves the screen).
  const pinRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = pinRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const [range, setRange] = useState<Range>("days");
  const [cmd, setCmd] = useState("");
  const [cmdBusy, setCmdBusy] = useState(false);
  const [flash, setFlash] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [peek, setPeek] = useState<CalEvent | null>(null);
  const [sub, setSub] = useState("");
  const finPart = FINANCE_PARTS.some((p) => p.id === sub) ? sub : "portfolio";
  const outPart = OUTSIDE_PARTS.some((p) => p.id === sub) ? sub : "weather";
  const kitPart = KITCHEN_PARTS.some((p) => p.id === sub) ? sub : "list";
  const musPart = MUSIC_PARTS.some((p) => p.id === sub) ? sub : "listen";
  const hillPart = HILLS_PARTS.some((p) => p.id === sub) ? sub : "climbed";
  const wrPart = sub === "wishlist" ? "wishlist" : "clothes";
  // Bumped when the command line adds to the shopping list, so the Today card reloads.
  const [shopKey, setShopKey] = useState(0);
  // Settings open in a drawer over the page, at a section ("profile", "news" …).
  const [settingsAt, setSettingsAt] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) =>
      setSettingsAt((e as CustomEvent<string>).detail || "profile");
    addEventListener("oos:settings", open);
    return () => removeEventListener("oos:settings", open);
  }, []);
  // Where the device is now: the briefing's weather is for this place, not only the home one.
  const here = useHere();
  const trafficNow = useRef<Traffic | null>(null);
  trafficNow.current = traffic;
  // Sent every 30 minutes, or sooner after moving; a new place gets a new briefing.
  useEffect(() => {
    if (!here) return;
    try {
      const last = JSON.parse(
        sessionStorage.getItem("oos-here-sent") || "null",
      ) as { t: number; at: [number, number] } | null;
      const far =
        !last ||
        Math.hypot(
          (here.at[0] - last.at[0]) * 111,
          (here.at[1] - last.at[1]) * 77,
        ) > 0.3;
      if (last && !far && Date.now() - last.t < 30 * 60e3) return;
      sessionStorage.setItem(
        "oos-here-sent",
        JSON.stringify({ t: Date.now(), at: here.at }),
      );
    } catch {}
    fetch("/api/here", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: here.at[0], lon: here.at[1] }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { moved?: boolean } | null) => {
        if (!j?.moved) return;
        const tr = trafficNow.current ? briefTraffic(trafficNow.current) : null;
        api<{ text: string; ai: boolean }>(
          "/api/brief",
          "POST",
          tr ? { traffic: tr } : {},
        )
          .then(setAiBrief)
          .catch(() => {});
      })
      .catch(() => {});
  }, [here]);
  const [peekErr, setPeekErr] = useState("");
  const [draftErr, setDraftErr] = useState("");
  const [aiBrief, setAiBrief] = useState<{ text: string; ai: boolean } | null>(
    null,
  );
  const [briefBusy, setBriefBusy] = useState(false);
  // In the evening the briefing card shows tomorrow's briefing first.
  const [briefFor, setBriefFor] = useState<"today" | "tomorrow">("today");
  const [tmrBrief, setTmrBrief] = useState<{
    text: string;
    ai: boolean;
  } | null>(null);
  useEffect(() => {
    if (new Date().getHours() >= 18) setBriefFor("tomorrow");
  }, []);
  useEffect(() => {
    if (briefFor !== "tomorrow" || tmrBrief) return;
    api<{ text: string; ai: boolean }>("/api/brief?for=tomorrow")
      .then(setTmrBrief)
      .catch(() =>
        setTmrBrief({
          text: "Tomorrow's briefing isn't available right now.",
          ai: false,
        }),
      );
  }, [briefFor, tmrBrief]);
  const [newTask, setNewTask] = useState({ title: "", date: "" });
  const [newNote, setNewNote] = useState("");
  const backdropDown = useRef(false);
  const [undoItem, setUndoItem] = useState<
    { type: "task"; item: Task } | { type: "note"; item: Note } | null
  >(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  // The open tab lives in the address (#calendar), so a reload keeps it.
  useEffect(() => {
    const read = () => {
      const [h, part] = location.hash.slice(1).split("/") as [View, string?];
      setView(VIEWS.some((v) => v.id === h) ? h : "today");
      setSub(part ?? "");
    };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  // A tab may have parts (Finance: Portfolio, Budget …), kept in the address as #markets/budget.
  function go(v: View, part = "") {
    setView(v);
    setSub(part);
    history.replaceState(
      null,
      "",
      v === "today" ? location.pathname : `#${v}${part ? `/${part}` : ""}`,
    );
  }

  // Number keys switch sections, unless you are typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        /INPUT|TEXTAREA|SELECT/.test(el.tagName) ||
        el.isContentEditable ||
        document.body.classList.contains("drawer-open")
      )
        return;
      const v = VIEWS[Number(e.key) - 1];
      if (v) go(v.id);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const loadCal = useCallback(async () => {
    try {
      setCal(await api<CalData>("/api/calendar"));
      setCalErr(false);
    } catch {
      setCalErr(true);
    }
  }, []);
  const loadTraffic = useCallback(() => {
    api<Traffic>("/api/traffic")
      .then(completeTraffic)
      .then(setTraffic)
      .catch((e) =>
        setTraffic({
          prefs: { roads: [], radiusKm: 0, routes: [], cameras: [], trips: [] },
          home: "",
          homeAt: [46.05, 14.5],
          events: null,
          travel: null,
          cameras: null,
          error: (e as Error).message,
        }),
      );
  }, []);

  useEffect(() => {
    (async () => {
      api<Me>("/api/me")
        .then(setMe)
        .catch(() => {});
      await importOldBrowserData();
      api<Task[]>("/api/tasks")
        .then(setTasks)
        .catch(() => {});
      api<Note[]>("/api/notes")
        .then(setNotes)
        .catch(() => {});
    })();
    loadCal();
    // A rewrite with traffic (below) may answer first; the stored one must not overwrite it.
    api<{ text: string; ai: boolean }>("/api/brief")
      .then((b) => setAiBrief((cur) => cur ?? b))
      .catch(() => {});
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    api<Weather>("/api/weather")
      .then(setWeather)
      .catch(() => setWeather({ place: "", error: "offline" }));
    loadTraffic();
    const t = setInterval(() => {
      loadCal();
      loadTraffic();
    }, 10 * 60_000);
    return () => clearInterval(t);
  }, [loadCal, loadTraffic]);

  const today = now ? ymd(now) : "";
  const tomorrow = today ? addDays(today, 1) : "";
  const weekEnd = today ? addDays(mondayOf(today), 6) : "";

  // The number on the app's icon (home-screen app): tasks overdue or due today. Off in Settings → Widgets.
  const dueCount = today ? tasks.filter((t) => !t.done && t.date && t.date <= today).length : -1;
  useEffect(() => {
    if (dueCount < 0 || !("setAppBadge" in navigator) || localStorage.getItem("oos-badge") === "0") return;
    (dueCount > 0 ? navigator.setAppBadge(dueCount) : navigator.clearAppBadge()).catch(() => {});
  }, [dueCount]);

  const days = useMemo(() => {
    if (!today) return [] as string[];
    if (range === "days") return [today, tomorrow];
    return Array.from({ length: 7 }, (_, i) => addDays(today, i));
  }, [range, today, tomorrow]);

  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("oos.hiddenKinds") ?? "[]");
      if (Array.isArray(v)) setHiddenKinds(v.filter((k) => k in KIND_META));
    } catch {}
  }, []);
  function toggleKind(k: KindOrOther) {
    setHiddenKinds((h) => {
      const next = h.includes(k) ? h.filter((x) => x !== k) : [...h, k];
      try {
        localStorage.setItem("oos.hiddenKinds", JSON.stringify(next));
      } catch {}
      return next;
    });
  }

  type Item =
    | { kind: "event"; key: string; sort: string; e: CalEvent }
    | { kind: "task"; key: string; sort: string; t: Task };

  const agenda = useMemo(
    () =>
      days.map((day) => {
        const items: Item[] = [];
        for (const e of cal?.events ?? []) {
          if (hiddenKinds.includes(kindOf(e))) continue;
          if (eventCovers(e, day))
            items.push({
              kind: "event",
              key: e.id,
              sort: e.allDay ? "00:00" : timeFmt.format(new Date(e.start)),
              e,
            });
        }
        for (const t of tasks)
          if (t.date === day)
            items.push({ kind: "task", key: t.id, sort: t.time ?? "23:59", t });
        items.sort((a, b) => a.sort.localeCompare(b.sort));
        return { day, items };
      }),
    [days, cal, tasks, hiddenKinds],
  );

  const open = useMemo(() => tasks.filter((t) => !t.done), [tasks]);
  const dueNow = open.filter((t) => !t.date || t.date <= today);
  const overdue = open.filter((t) => t.date && t.date < today);
  const columns = useMemo(
    () => [
      {
        id: "now",
        title: "Today",
        hint: "due today or overdue",
        list: open.filter((t) => t.date && t.date <= today),
      },
      {
        id: "week",
        title: "This week",
        hint: "until Sunday",
        list: open.filter((t) => t.date && t.date > today && t.date <= weekEnd),
      },
      {
        id: "later",
        title: "Later",
        hint: "after this week",
        list: open.filter((t) => t.date && t.date > weekEnd),
      },
      {
        id: "nodate",
        title: "No date",
        hint: "whenever",
        list: open.filter((t) => !t.date),
      },
    ],
    [open, today, weekEnd],
  );

  const briefing = useMemo(() => {
    if (!now) return "";
    const todays = (cal?.events ?? []).filter((e) => eventCovers(e, today));
    const upcoming = todays
      .filter((e) => !e.allDay && new Date(e.end ?? e.start) > now)
      .sort((a, b) => a.start.localeCompare(b.start));
    const parts: string[] = [];
    if (me?.name)
      parts.push(
        `${now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Hi" : "Good evening"}, ${me.name}.`,
      );
    if (!todays.length) parts.push("Nothing in your calendar today.");
    else if (upcoming.length)
      parts.push(
        `${plural(todays.length, "event")} today, next at ${timeFmt.format(new Date(upcoming[0].start))}: ${upcoming[0].title}.`,
      );
    else parts.push("Today's events are over.");
    if (dueNow.length)
      parts.push(
        `Open tasks: ${dueNow.length}${overdue.length ? `, ${overdue.length} overdue` : ""}.`,
      );
    // Shown until the server's briefing arrives; same rules: short, red alerts only.
    if (weather?.now && weather.now.temp !== null) {
      const d = weather.days?.[0];
      const t = Math.round(weather.now.temp);
      const feels =
        weather.now.feels != null && weather.now.feels !== t
          ? `, feels like ${weather.now.feels} °C`
          : "";
      const range =
        d && d.min != null && d.max != null
          ? `; low ${Math.round(d.min)}, high ${Math.round(d.max)} °C`
          : "";
      const rain = d?.rain ?? 0;
      parts.push(
        `${weather.place || "Outside"}: ${t} °C${feels}${range}${rain >= 2 ? `, about ${Math.round(rain)} mm of rain, take an umbrella` : ""}.`,
      );
    }
    const red = weather?.warnings?.find((w) => w.level >= 4);
    if (red)
      parts.push(
        `Red alert: ${red.headline.replace(/\s*-\s*Slovenia.*$/, "")}.`,
      );
    return parts.join(" ");
  }, [now, me, cal, today, dueNow.length, overdue.length, weather]);

  async function refreshBrief() {
    setBriefBusy(true);
    if (briefFor === "tomorrow") {
      try {
        setTmrBrief(
          await api<{ text: string; ai: boolean }>(
            "/api/brief?for=tomorrow",
            "POST",
            {},
          ),
        );
      } catch {}
      setBriefBusy(false);
      return;
    }
    try {
      const tr = traffic ? briefTraffic(traffic) : null;
      setAiBrief(
        await api<{ text: string; ai: boolean }>(
          "/api/brief",
          "POST",
          tr ? { traffic: tr } : {},
        ),
      );
    } catch {}
    setBriefBusy(false);
  }

  // The server usually can't reach promet.si, so once a day (and when traffic changes a lot) the browser
  // rewrites the briefing with the traffic it worked out.
  useEffect(() => {
    const tr = traffic ? briefTraffic(traffic) : null;
    if (!tr || !today) return;
    const sig = JSON.stringify([
      tr.events.map((e) => e.title),
      tr.trips.map((t) => Math.round(t.delayMin / 10)),
    ]);
    const key = `oos-brief-traffic-${today}`;
    try {
      if (localStorage.getItem(key) === sig) return;
      localStorage.setItem(key, sig);
    } catch {
      return;
    }
    api<{ text: string; ai: boolean }>("/api/brief", "POST", { traffic: tr })
      .then(setAiBrief)
      .catch(() => {});
  }, [traffic, today]);

  function addEventLocal(ev: CalEvent) {
    setCal((c) =>
      c
        ? {
            ...c,
            events: sortEvents([...c.events.filter((x) => x.id !== ev.id), ev]),
          }
        : c,
    );
    setCalKey((k) => k + 1);
  }

  /** Saves confirmed items; returns a short summary. */
  async function saveItems(items: InputItem[]) {
    const done: string[] = [];
    for (const it of items) {
      if (it.type === "note") {
        const n = await api<Note>("/api/notes", "POST", { text: it.text });
        setNotes((l) => [n, ...l]);
        done.push("a note");
      } else if (it.type === "task") {
        const t = await api<Task>("/api/tasks", "POST", {
          title: it.title,
          date: it.date,
        });
        setTasks((l) => [...l, t]);
        done.push(`task “${it.title}”`);
      } else {
        const ev = await api<CalEvent>("/api/events", "POST", {
          title: it.title,
          day: it.date,
          startTime: it.start ?? "",
          endTime: it.end ?? "",
          place: it.place ?? "",
          kind: it.kind ?? "personal",
        });
        addEventLocal(ev);
        done.push(`event “${it.title}”`);
      }
    }
    return `Added ${done.join(", ")}.`;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = cmd.trim();
    if (!text) {
      setFlash(
        "Try “tomorrow 3pm coffee with Maja and buy milk by Friday”, “n: gift idea” or “k: milk, eggs” for the shopping list.",
      );
      return;
    }
    setCmdBusy(true);
    setFlash("");
    try {
      // Quick notes skip the AI.
      const quick = text.match(/^(n|z|note|zapisek)\s*:\s*(.+)$/i);
      if (quick) {
        setFlash(await saveItems([{ type: "note", text: quick[2].trim() }]));
        setCmd("");
        return;
      }
      // "k: milk, eggs" (kupi / buy / shop) goes straight to the shopping list.
      const shop = text.match(/^(k|kupi|buy|shop)\s*:\s*(.+)$/i);
      if (shop) {
        const r = await api<{ added?: number }>("/api/kitchen", "POST", {
          type: "items",
          text: shop[2],
        });
        setFlash(
          r.added
            ? `Added ${r.added} to the shopping list.`
            : "Already on the shopping list.",
        );
        setShopKey((k) => k + 1);
        setCmd("");
        return;
      }
      const r = await api<{ items: InputItem[]; ai: boolean }>(
        "/api/ai/parse",
        "POST",
        { text },
      );
      if (!r.items.length) {
        setFlash(
          "Couldn't find anything to add. Try “tomorrow 10:00 exam” or “buy milk”.",
        );
        return;
      }
      setPending({
        items: r.items.map((it) => ({ ...it, on: true })),
        ai: r.ai,
      });
    } catch (err) {
      setFlash((err as Error).message);
    } finally {
      setCmdBusy(false);
    }
  }

  async function confirmPending() {
    if (!pending) return;
    const chosen = pending.items
      .filter((i) => i.on)
      .map((i) => {
        const it: Partial<typeof i> = { ...i };
        delete it.on;
        return it as InputItem;
      });
    setCmdBusy(true);
    try {
      setFlash(chosen.length ? await saveItems(chosen) : "Nothing added.");
      setPending(null);
      setCmd("");
    } catch (err) {
      setFlash((err as Error).message);
    } finally {
      setCmdBusy(false);
    }
  }

  async function toggle(t: Task) {
    setTasks((l) =>
      l.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)),
    );
    api(`/api/tasks/${t.id}`, "PATCH", { done: !t.done }).catch(() =>
      setTasks((l) =>
        l.map((x) => (x.id === t.id ? { ...x, done: t.done } : x)),
      ),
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
    await Promise.all(
      done.map((t) => api(`/api/tasks/${t.id}`, "DELETE").catch(() => {})),
    );
  }
  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.title.trim()) return;
    try {
      const t = await api<Task>("/api/tasks", "POST", {
        title: newTask.title,
        date: newTask.date || null,
      });
      setTasks((l) => [...l, t]);
      setNewTask({ title: "", date: "" });
    } catch (err) {
      setFlash((err as Error).message);
    }
  }
  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!newNote.trim()) return;
    try {
      const n = await api<Note>("/api/notes", "POST", { text: newNote });
      setNotes((l) => [n, ...l]);
      setNewNote("");
    } catch (err) {
      setFlash((err as Error).message);
    }
  }
  async function pinNote(n: Note) {
    const flip = (v: boolean) => setNotes((l) => l.map((x) => (x.id === n.id ? { ...x, pinned: v } : x)));
    flip(!n.pinned);
    try {
      await api(`/api/notes/${n.id}`, "PATCH", { pinned: !n.pinned });
    } catch (err) {
      flip(n.pinned);
      setFlash((err as Error).message);
    }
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

  function newEvent(d: Partial<Draft> = {}) {
    setDraftErr("");
    setDraft({
      title: "",
      day: today,
      startTime: "",
      endTime: "",
      place: "",
      kind: "personal",
      ...d,
    });
  }
  function editEvent(e: CalEvent) {
    if (!e.own) {
      setPeekErr("");
      return setPeek(e);
    }
    setDraftErr("");
    setDraft({
      id: e.own.id,
      title: e.title,
      day: e.own.day,
      startTime: e.own.startTime ?? "",
      endTime: e.own.endTime ?? "",
      place: e.location ?? "",
      kind: e.kind ?? "personal",
    });
  }
  async function moveEvent(
    e: CalEvent,
    day: string,
    startTime: string,
    endTime: string,
  ) {
    try {
      addEventLocal(
        await api<CalEvent>(`/api/events/${e.own!.id}`, "PATCH", {
          title: e.title,
          day,
          startTime,
          endTime,
          place: e.location ?? "",
          kind: e.kind ?? "personal",
        }),
      );
    } catch (err) {
      setFlash((err as Error).message);
    }
  }
  async function saveDraft(ev: React.FormEvent) {
    ev.preventDefault();
    if (!draft) return;
    try {
      addEventLocal(
        await api<CalEvent>(
          draft.id ? `/api/events/${draft.id}` : "/api/events",
          draft.id ? "PATCH" : "POST",
          draft,
        ),
      );
      setDraft(null);
    } catch (err) {
      setDraftErr((err as Error).message);
    }
  }
  /** Hides an imported event (just this one, or every event with its title in that calendar). */
  async function hideEvent(e: CalEvent, all: boolean) {
    setPeekErr("");
    try {
      await api(
        "/api/hidden",
        "POST",
        all
          ? {
              type: "series",
              value: `${e.cal}\u0001${e.title}`,
              label: `${e.title} (${e.cal}, all)`,
            }
          : {
              type: "one",
              value: e.id,
              label: `${e.title} · ${e.allDay ? e.start : shortDayFmt.format(new Date(e.start))}`,
            },
      );
      setCal((c) =>
        c
          ? {
              ...c,
              events: c.events.filter((x) =>
                all ? !(x.cal === e.cal && x.title === e.title) : x.id !== e.id,
              ),
            }
          : c,
      );
      setCalKey((k) => k + 1);
      setPeek(null);
      setFlash(
        all
          ? `Hidden: every “${e.title}”. Undo in Settings → Hidden events.`
          : "Hidden. Undo in Settings → Hidden events.",
      );
    } catch (err) {
      setPeekErr((err as Error).message);
    }
  }
  async function deleteDraft() {
    if (!draft?.id) return;
    try {
      await api(`/api/events/${draft.id}`, "DELETE");
      setCal((c) =>
        c
          ? { ...c, events: c.events.filter((x) => x.id !== `own:${draft.id}`) }
          : c,
      );
      setCalKey((k) => k + 1);
      setDraft(null);
    } catch (err) {
      setDraftErr((err as Error).message);
    }
  }

  const w = weather;

  const taskRow = (t: Task) => (
    <li
      key={t.id}
      className={t.done ? "done" : t.date && t.date < today ? "late" : ""}
    >
      <label>
        <input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
        <span className="tk">
          <span className="tk-t">{t.title}</span>
          {t.date && (
            <small>
              {dayLabel(t.date, today)}
              {t.time ? ` ${t.time}` : ""}
            </small>
          )}
        </span>
      </label>
      {t.synced ? (
        <span
          className="synced"
          title="Deadline from a linked calendar. Tick it when done; it updates on its own."
        >
          ⟳
        </span>
      ) : (
        <button
          className="x"
          aria-label={`Delete ${t.title}`}
          onClick={() => removeTask(t)}
        >
          ×
        </button>
      )}
    </li>
  );

  return (
    <div className="app">
      <header className="top">
        <div>
          <div className="clock">{now ? <Odometer text={timeFmt.format(now)} /> : "--:--"}</div>
          <div className="date">{now ? dayFmt.format(now) : ""}</div>
        </div>
        <div className="top-r">
          <button
            className="me"
            aria-label="Settings and profile"
            aria-haspopup="dialog"
            onClick={() => setSettingsAt("profile")}
          >
            {me?.name || me?.username || "Profile"} · Settings
          </button>
          <div className="wx" aria-live="polite">
            {w?.now && w.now.temp !== null ? (
              <button
                className="wx-btn as-link"
                onClick={() => go("outside", "weather")}
                aria-label={`Weather: ${Math.round(w.now.temp)} degrees, ${w.now.text}. Open weather and traffic`}
              >
                <div className="wx-t">{Math.round(w.now.temp)}°</div>
                <div className="wx-d">
                  {w.place}
                  <br />
                  {w.now.text}
                  {w.now.feels != null &&
                  w.now.feels !== Math.round(w.now.temp) ? (
                    <span className="wx-fl"> · feels {w.now.feels}°</span>
                  ) : null}
                  {w.warnings?.length ? (
                    <span className="wx-alert"> · ⚠ warning</span>
                  ) : null}
                </div>
              </button>
            ) : (
              <div className="wx-d">
                {w?.error ? "Weather unavailable" : "Loading weather…"}
              </div>
            )}
          </div>
        </div>
      </header>

      <TickerTape kind="markets" onOpen={() => go("markets", "markets")} />
      <TickerTape kind="news" onOpen={() => go("news")} />

      <form className="cmd" onSubmit={submit}>
        <span aria-hidden>&gt;</span>
        <input
          id="cmd"
          value={cmd}
          onChange={(e) => {
            setCmd(e.target.value);
            setFlash("");
          }}
          placeholder="tomorrow 3pm coffee with Maja, buy milk by Friday, n: idea"
          aria-label="Add with AI: events, tasks and notes"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={500}
        />
        <button type="submit" disabled={cmdBusy} aria-busy={cmdBusy}>
          {cmdBusy ? "…" : "Add"}
        </button>
      </form>
      {flash && (
        <p className="flash" role="status">
          {flash}
        </p>
      )}

      {pending && (
        <section className="card confirm" aria-labelledby="cf-h">
          <div className="head">
            <h2 id="cf-h">
              Add these?
              {pending.ai && (
                <span
                  className="ai"
                  title="Read by AI (Groq). Check before adding."
                >
                  AI
                </span>
              )}
            </h2>
          </div>
          <ul className="list">
            {pending.items.map((it, i) => {
              const d = describe(it, today);
              return (
                <li key={i}>
                  <label className="what row">
                    <input
                      type="checkbox"
                      checked={it.on}
                      onChange={() =>
                        setPending({
                          ...pending,
                          items: pending.items.map((x, j) =>
                            j === i ? { ...x, on: !x.on } : x,
                          ),
                        })
                      }
                    />
                    <span
                      className={`kind k-${it.type}`}
                      style={
                        it.type === "event"
                          ? {
                              background:
                                KIND_META[it.kind ?? "personal"].color,
                              color: KIND_META[it.kind ?? "personal"].ink,
                            }
                          : undefined
                      }
                    >
                      {d.kind}
                    </span>
                    <span className="txt">
                      {d.text}
                      {d.when && <small>{d.when}</small>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="actions">
            <button className="btn ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button
              className="btn"
              onClick={confirmPending}
              disabled={cmdBusy || !pending.items.some((i) => i.on)}
            >
              Add {pending.items.filter((i) => i.on).length}
            </button>
          </div>
        </section>
      )}

      <div ref={pinRef} className="views-pin" aria-hidden="true" />
      <TabBar
        tabs={VIEWS.map((v) => ({
          id: v.id,
          label: v.label,
          count: v.id === "tasks" ? dueNow.length : v.id === "notes" ? notes.length : 0,
        }))}
        value={view}
        stuck={stuck}
        onPick={(id) => go(id as View)}
      />

      {view === "today" && (
        <>
          <section className="brief card lime">
            <div className="head">
              <h2>
                Briefing
                {(briefFor === "today" ? aiBrief : tmrBrief)?.ai && (
                  <span
                    className="ai"
                    title="Written by AI (Groq) from your calendar, tasks and weather"
                  >
                    AI
                  </span>
                )}
              </h2>
              <div className="brief-tools">
                <Seg value={briefFor} role="tablist" aria-label="Briefing for">
                  {(["today", "tomorrow"] as const).map((k) => (
                    <button
                      key={k}
                      role="tab"
                      aria-selected={briefFor === k}
                      className={briefFor === k ? "on" : ""}
                      onClick={() => setBriefFor(k)}
                    >
                      {k === "today" ? "Today" : "Tomorrow"}
                    </button>
                  ))}
                </Seg>
                <button
                  className="re"
                  onClick={refreshBrief}
                  disabled={briefBusy}
                  aria-busy={briefBusy}
                  aria-label="Write the briefing again"
                >
                  {briefBusy ? "Writing…" : "Refresh"}
                </button>
              </div>
            </div>
            <p>
              {briefFor === "today"
                ? aiBrief?.text || briefing || "…"
                : tmrBrief?.text || "Writing tomorrow's briefing…"}
            </p>
          </section>

          <div className="grid">
            <section className="card agenda">
              <div className="head">
                <h2>Schedule</h2>
                <Seg value={range} role="tablist" aria-label="Schedule range">
                  {(["days", "week"] as Range[]).map((t) => (
                    <button
                      key={t}
                      role="tab"
                      aria-selected={range === t}
                      className={range === t ? "on" : ""}
                      onClick={() => setRange(t)}
                    >
                      {t === "days" ? "Today & tomorrow" : "7 days"}
                    </button>
                  ))}
                </Seg>
              </div>
              {!cal && !calErr && <p className="muted">Loading calendars…</p>}
              {calErr && (
                <p className="muted">
                  Couldn&apos;t load calendars.{" "}
                  <button className="link" onClick={loadCal}>
                    Try again
                  </button>
                </p>
              )}
              {cal && cal.calendars.length === 0 && (
                <p className="muted">
                  No calendars linked.{" "}
                  <button
                    className="link"
                    onClick={() => setSettingsAt("calendars")}
                  >
                    Link Google, Apple or your school calendar
                  </button>
                  .
                </p>
              )}
              {now && (
                <div className={`sp-cols ${range}`}>
                  {agenda.map(({ day, items }) => (
                    <DayPlan
                      key={day}
                      day={day}
                      label={dayLabel(day, today)}
                      events={items.flatMap((it) =>
                        it.kind === "event" ? [it.e] : [],
                      )}
                      tasks={items.flatMap((it) =>
                        it.kind === "task" ? [it.t] : [],
                      )}
                      now={now}
                      compact={range === "week"}
                      onOpen={(e) => (e.own ? editEvent(e) : setPeek(e))}
                      onToggle={toggle}
                    />
                  ))}
                </div>
              )}
              <div className="row-btns">
                <button
                  className="btn add"
                  onClick={() => newEvent({ day: today })}
                >
                  + Event
                </button>
                <button
                  className="btn ghost add"
                  onClick={() => go("calendar")}
                >
                  Open calendar
                </button>
              </div>
              {cal && cal.errors.length > 0 && (
                <p className="err small">
                  Problem with: {cal.errors.join(", ")}
                </p>
              )}
              {cal && cal.events.length > 0 && (
                <KindLegend hidden={hiddenKinds} onToggle={toggleKind} />
              )}
            </section>

            <div className="today-rest">
              <section className="card">
                <h2>Tasks · {dueNow.length} for now</h2>
                {dueNow.length === 0 && (
                  <p className="muted">
                    Nothing due. Add a task in the line above.
                  </p>
                )}
                <ul className="list tasks">
                  {[...dueNow]
                    .sort(
                      (a, b) =>
                        (a.date ?? "9").localeCompare(b.date ?? "9") ||
                        a.created - b.created,
                    )
                    .slice(0, 8)
                    .map(taskRow)}
                </ul>
                <button className="link" onClick={() => go("tasks")}>
                  All tasks →
                </button>
              </section>

              {pinned.length > 0 && (
                <section className="card pinned-card">
                  <h2>Pinned</h2>
                  <ul className="list pinned-list">
                    {pinned.slice(0, 4).map((n) => (
                      <li key={n.id}>
                        <p>{n.text}</p>
                      </li>
                    ))}
                  </ul>
                  <button className="link" onClick={() => go("notes")}>
                    {pinned.length > 4 ? `All ${pinned.length} pinned notes →` : "All notes →"}
                  </button>
                </section>
              )}

              <StudyCard onMore={() => go("study")} />
              <ShoppingCard
                onMore={() => go("kitchen", "list")}
                onWeek={() => go("kitchen", "week")}
                refreshKey={shopKey}
              />
              <MealsCard onMore={() => go("kitchen", "meals")} />
              <MusicCard onMore={(p) => go("music", p)} />
              <HillsCard onMore={(p) => go("hills", p)} />
              <DiyCard onMore={() => go("diy")} />
              <News compact onMore={() => go("news")} />
              <Budget compact onMore={() => go("markets", "budget")} />
              <WeatherCard
                w={w}
                today={today}
                onMore={() => go("outside", "weather")}
              />
              <WhatToWear onWardrobe={() => go("wardrobe", "clothes")} />
              <TrafficCard t={traffic} onMore={() => go("outside", "traffic")} />
            </div>
          </div>
        </>
      )}

      {view === "calendar" && today && (
        <div className="single">
          <WeekCalendar
            today={today}
            tasks={tasks}
            refreshKey={calKey}
            onNew={(d) => newEvent(d)}
            onEdit={editEvent}
            onMove={moveEvent}
            onToggleTask={toggle}
            hidden={hiddenKinds}
            onToggleKind={toggleKind}
          />
          <WorkMonth today={today} refreshKey={calKey} />
        </div>
      )}

      {view === "tasks" && (
        <div className="single">
          <form className="card addrow" onSubmit={addTask}>
            <input
              value={newTask.title}
              onChange={(e) =>
                setNewTask({ ...newTask, title: e.target.value })
              }
              placeholder="New task"
              aria-label="New task"
              maxLength={200}
            />
            <input
              type="date"
              value={newTask.date}
              onChange={(e) => setNewTask({ ...newTask, date: e.target.value })}
              aria-label="Due date (optional)"
            />
            <button className="btn">Add</button>
          </form>
          <div className="cols">
            {columns.map((c) => (
              <section key={c.id} className={`card col col-${c.id}`}>
                <h2>
                  {c.title} · {c.list.length}
                </h2>
                <p className="small muted">{c.hint}</p>
                <ul className="list tasks">
                  {[...c.list]
                    .sort(
                      (a, b) =>
                        (a.date ?? "").localeCompare(b.date ?? "") ||
                        a.created - b.created,
                    )
                    .map(taskRow)}
                </ul>
                {c.list.length === 0 && <p className="muted small">Empty.</p>}
              </section>
            ))}
          </div>
          {tasks.some((t) => t.done) && (
            <details className="card help">
              <summary>Done · {tasks.filter((t) => t.done).length}</summary>
              <ul className="list tasks">
                {tasks.filter((t) => t.done).map(taskRow)}
              </ul>
              <button className="link" onClick={clearDone}>
                Clear done tasks
              </button>
            </details>
          )}
        </div>
      )}

      {view === "markets" && (
        <>
          <SubTabs
            label="Finance"
            tabs={FINANCE_PARTS}
            value={finPart}
            onChange={(p) => go("markets", p)}
          />
          {finPart === "portfolio" && (
            <div className="single">
              <Portfolio />
              <Dca />
            </div>
          )}
          {finPart === "budget" && (
            <div className="single">
              <Budget />
            </div>
          )}
          {finPart === "markets" && <Markets />}
          {finPart === "plan" && (
            <div className="single">
              <FinancePlan />
            </div>
          )}
        </>
      )}

      {view === "news" && (
        <div className="single">
          <News />
        </div>
      )}

      {view === "outside" && (
        <>
          <SubTabs
            label="Outside"
            tabs={OUTSIDE_PARTS}
            value={outPart}
            onChange={(p) => go("outside", p)}
          />
          {outPart === "spin" ? (
            <Spin />
          ) : (
            <Outside
              w={w}
              today={today}
              traffic={traffic}
              reloadTraffic={loadTraffic}
              part={outPart}
            />
          )}
        </>
      )}

      {view === "hills" && (
        <>
          <SubTabs label="Hills" tabs={HILLS_PARTS} value={hillPart} onChange={(p) => go("hills", p)} />
          <Hills part={hillPart} onPart={(p) => go("hills", p)} />
        </>
      )}

      {view === "garage" && <Garage today={today} />}

      {view === "study" && <Study />}

      {view === "kitchen" && (
        <>
          <SubTabs
            label="Kitchen"
            tabs={KITCHEN_PARTS}
            value={kitPart}
            onChange={(p) => go("kitchen", p)}
          />
          {kitPart === "meals" ? (
            <Meals />
          ) : (
            <Kitchen key={shopKey} part={kitPart} onPart={(p) => go("kitchen", p)} />
          )}
        </>
      )}

      {view === "wardrobe" && (
        <>
          <SubTabs
            label="Wardrobe"
            tabs={WARDROBE_PARTS}
            value={wrPart}
            onChange={(p) => go("wardrobe", p)}
          />
          <WardrobeTab key={wrPart} part={wrPart} />
        </>
      )}

      {view === "music" && (
        <>
          <SubTabs
            label="Music"
            tabs={MUSIC_PARTS}
            value={musPart}
            onChange={(p) => go("music", p)}
          />
          <Music part={musPart} onPart={(p) => go("music", p)} />
        </>
      )}

      {view === "diy" && <Diy />}

      {view === "notes" && (
        <div className="single">
          <form className="card addrow" onSubmit={addNote}>
            <textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Write a note…"
              aria-label="New note"
              rows={2}
              maxLength={1000}
            />
            <button className="btn">Save</button>
          </form>
          {notes.length === 0 && (
            <p className="muted">
              No notes yet. You can also type “n: …” in the line above.
            </p>
          )}
          <div className="notes-grid">
            {sortedNotes.map((n) => (
              <article key={n.id} className={`card note${n.pinned ? " pinned" : ""}`}>
                <p>{n.text}</p>
                <footer>
                  <small className="muted">
                    {n.pinned ? "Pinned · " : ""}
                    {dayLabel(ymd(new Date(n.created)), today)}
                  </small>
                  <span className="note-btns">
                    <button
                      className="pin"
                      aria-pressed={n.pinned}
                      aria-label={n.pinned ? "Unpin note" : "Pin note to the top and to Today"}
                      title={n.pinned ? "Unpin" : "Pin to the top and to Today"}
                      onClick={() => pinNote(n)}
                    >
                      {n.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button
                      className="x"
                      aria-label="Delete note"
                      onClick={() => removeNote(n)}
                    >
                      ×
                    </button>
                  </span>
                </footer>
              </article>
            ))}
          </div>
        </div>
      )}

      {draft && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ev-h"
          // Closes only when the press also started on the backdrop: the click that follows a tap on the calendar must not close it.
          onPointerDown={(e) =>
            (backdropDown.current = e.target === e.currentTarget)
          }
          onClick={(e) =>
            e.target === e.currentTarget &&
            backdropDown.current &&
            setDraft(null)
          }
        >
          <form className="card sheet" onSubmit={saveDraft}>
            <h2 id="ev-h">{draft.id ? "Edit event" : "New event"}</h2>
            <label htmlFor="ev-title">Title</label>
            <input
              id="ev-title"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              required
              maxLength={200}
              autoFocus
            />
            <label htmlFor="ev-day">Date</label>
            <input
              id="ev-day"
              type="date"
              value={draft.day}
              onChange={(e) => setDraft({ ...draft, day: e.target.value })}
              required
            />
            <div className="two">
              <div>
                <label htmlFor="ev-start">Start</label>
                <input
                  id="ev-start"
                  type="time"
                  value={draft.startTime}
                  onChange={(e) =>
                    setDraft({ ...draft, startTime: e.target.value })
                  }
                />
              </div>
              <div>
                <label htmlFor="ev-end">End</label>
                <input
                  id="ev-end"
                  type="time"
                  value={draft.endTime}
                  onChange={(e) =>
                    setDraft({ ...draft, endTime: e.target.value })
                  }
                  disabled={!draft.startTime}
                />
              </div>
            </div>
            <p className="small muted">
              Without a time the event lasts all day.
            </p>
            <span className="lbl" id="ev-kind">
              Type
            </span>
            <div className="kpick" role="group" aria-labelledby="ev-kind">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={draft.kind === k}
                  onClick={() => setDraft({ ...draft, kind: k })}
                >
                  <i style={{ background: KIND_META[k].color }} />
                  {KIND_META[k].label}
                </button>
              ))}
            </div>
            <label htmlFor="ev-place">Place (optional)</label>
            <input
              id="ev-place"
              value={draft.place}
              onChange={(e) => setDraft({ ...draft, place: e.target.value })}
              maxLength={200}
            />
            {draft.id && draft.startTime && (
              <EventReminder eventId={`own:${draft.id}`} />
            )}
            {draftErr && (
              <p className="err" role="alert">
                {draftErr}
              </p>
            )}
            <div className="actions">
              {draft.id && (
                <button
                  type="button"
                  className="btn ghost danger"
                  onClick={deleteDraft}
                >
                  Delete
                </button>
              )}
              <button
                type="button"
                className="btn ghost"
                onClick={() => setDraft(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {peek && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pk-h"
          onPointerDown={(e) =>
            (backdropDown.current = e.target === e.currentTarget)
          }
          onClick={(e) =>
            e.target === e.currentTarget &&
            backdropDown.current &&
            setPeek(null)
          }
        >
          <div className="card sheet">
            <h2 id="pk-h">{peek.title}</h2>
            <p className="pk-meta">
              <span
                className="dot k"
                style={{
                  background: KIND_META[kindOf(peek)].color,
                  color: KIND_META[kindOf(peek)].ink,
                }}
              >
                {KIND_META[kindOf(peek)].label}
              </span>
              {peek.allDay
                ? `${dayLabel(peek.start, today)}, all day`
                : `${dayLabel(eventDay(peek), today)}, ${timeFmt.format(new Date(peek.start))}${peek.end ? `–${timeFmt.format(new Date(peek.end))}` : ""}`}
            </p>
            {peek.location && <p>{peek.location}</p>}
            <EventReminder eventId={peek.id} allDay={peek.allDay} />
            <p className="small muted">
              From your calendar “{peek.cal}”. Change it there; here you can
              hide it, e.g. another group’s classes.
            </p>
            {peekErr && (
              <p className="err" role="alert">
                {peekErr}
              </p>
            )}
            <div className="actions wrap">
              <button
                className="btn ghost"
                onClick={() => hideEvent(peek, false)}
              >
                Hide this one
              </button>
              <button
                className="btn ghost"
                onClick={() => hideEvent(peek, true)}
              >
                Hide all “
                {peek.title.length > 28
                  ? peek.title.slice(0, 27) + "…"
                  : peek.title}
                ”
              </button>
              <button className="btn" onClick={() => setPeek(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <UpdateNotice />
      <PointerFx />
      {undoItem && (
        <div className="toast" role="status">
          Deleted. <button onClick={undo}>Undo</button>
          <button
            className="x"
            aria-label="Close"
            onClick={() => setUndoItem(null)}
          >
            ×
          </button>
        </div>
      )}
      {settingsAt && (
        <SettingsDrawer
          at={settingsAt}
          onClose={() => {
            setSettingsAt(null);
            // Calendars, place or name may have changed.
            loadCal();
            api<Me>("/api/me")
              .then(setMe)
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
