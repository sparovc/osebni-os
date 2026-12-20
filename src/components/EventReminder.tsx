"use client";

import { useEffect, useState } from "react";

const CHOICES = [5, 10, 15, 30, 60, 120, 1440];
const label = (m: number) =>
  m >= 1440
    ? "1 day before"
    : m >= 60
      ? `${m / 60} h before`
      : `${m} min before`;

// One shared copy per page: the user's own reminders per event.
let cache: Promise<Record<string, number | null>> | null = null;
const load = () =>
  (cache ??= fetch("/api/reminders")
    .then((r) => (r.ok ? r.json() : { events: {} }))
    .then((j) => j.events ?? {})
    .catch(() => ({})));

/**
 * Reminder for one event: the general setting (Settings → Notifications), none, or its own time.
 * Changes are saved at once.
 */
export default function EventReminder({
  eventId,
  allDay,
}: {
  eventId: string;
  allDay?: boolean;
}) {
  const [value, setValue] = useState<string>("default");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    load().then((m) =>
      setValue(
        eventId in m
          ? m[eventId] === null
            ? "off"
            : String(m[eventId])
          : "default",
      ),
    );
  }, [eventId]);
  if (allDay) return null;

  async function change(v: string) {
    setValue(v);
    setMsg("");
    const r = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventId,
        minutes: v === "default" ? "default" : v === "off" ? null : Number(v),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setMsg(j.error || "Not saved.");
    cache = Promise.resolve(j.events ?? {});
    setMsg("Saved.");
  }

  return (
    <div className="ev-rem">
      <label htmlFor={`rem-${eventId}`}>Reminder</label>
      <select
        id={`rem-${eventId}`}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        <option value="default">As in settings</option>
        <option value="off">No reminder</option>
        {CHOICES.map((m) => (
          <option key={m} value={m}>
            {label(m)}
          </option>
        ))}
      </select>
      {msg && <span className="small muted">{msg}</span>}
    </div>
  );
}
