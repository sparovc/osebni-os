"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Obvestila from "@/components/Obvestila";

type Me = { username: string; name: string; place: string };
type Cal = { id: string; name: string; color: string; host: string; kind?: string };

async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = "/login";
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

export default function Settings() {
  const [me, setMe] = useState<Me | null>(null);
  const [cals, setCals] = useState<Cal[]>([]);
  const [msg, setMsg] = useState<{ k: string; text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [deadlines, setDeadlines] = useState(false);

  useEffect(() => {
    setIsNew(new URLSearchParams(location.search).has("new"));
    api<Me>("/api/me").then(setMe).catch(() => {});
    api<Cal[]>("/api/calendars").then(setCals).catch(() => {});
  }, []);

  const say = (k: string, text: string, err = false) => setMsg({ k, text, err });

  async function run(k: string, fn: () => Promise<void>) {
    setBusy(k);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      say(k, (e as Error).message, true);
    } finally {
      setBusy("");
    }
  }

  const note = (k: string) => (msg?.k === k ? <p className={msg.err ? "err" : "ok"} role="status">{msg.text}</p> : null);

  return (
    <div className="app settings">
      <header className="bar">
        <Link href="/" className="back">← Back</Link>
        <h1>Settings</h1>
      </header>

      {isNew && (
        <section className="card lime">
          <h2>Hi{me?.name ? `, ${me.name}` : ""}!</h2>
          <p>To start, link your calendars below and set your place for the weather. Then go back to the dashboard.</p>
        </section>
      )}

      <section className="card">
        <h2>Calendars</h2>
        {cals.length === 0 && <p className="muted">No calendars linked yet.</p>}
        <ul className="list">
          {cals.map((c) => (
            <li key={c.id}>
              <span className="swatch" style={{ background: c.color }} />
              <span className="what">
                {c.name}
                <small>{c.kind === "tasks" ? `${c.host} · deadlines → Tasks` : c.host}</small>
              </span>
              <button
                className="btn ghost"
                disabled={busy === c.id}
                onClick={() =>
                  run(c.id, async () => {
                    await api(`/api/calendars/${c.id}`, "DELETE");
                    setCals((l) => l.filter((x) => x.id !== c.id));
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          className="stackform"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            const f = { name: fd.get("name"), url: fd.get("url"), kind: fd.get("deadlines") ? "tasks" : "events" };
            run("cal", async () => {
              const c = await api<Cal & { upcoming: number }>("/api/calendars", "POST", f);
              setCals((l) => [...l, c]);
              form.reset();
              setDeadlines(false);
              say(
                "cal",
                c.kind === "tasks"
                  ? `Linked: ${c.name}. ${c.upcoming} deadlines found; they are now in Tasks.`
                  : `Linked: ${c.name}. ${c.upcoming} events in the next 30 days.`,
              );
            });
          }}
        >
          <label htmlFor="cal-name">Name</label>
          <input id="cal-name" name="name" placeholder="e.g. Google, Apple, School" required maxLength={40} />
          <label htmlFor="cal-url">Link (.ics or webcal://)</label>
          <input
            id="cal-url"
            name="url"
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            required
            inputMode="url"
            autoCapitalize="none"
            onChange={(e) => /\/calendar\/export_execute\.php/i.test(e.target.value) && setDeadlines(true)}
          />
          <label className="check">
            <input type="checkbox" name="deadlines" checked={deadlines} onChange={(e) => setDeadlines(e.target.checked)} />
            Deadlines: add its items to Tasks (Moodle, Arnes učilnice)
          </label>
          <button className="btn" disabled={busy === "cal"}>{busy === "cal" ? "Checking link…" : "Link calendar"}</button>
          {note("cal")}
        </form>
        <details className="help">
          <summary>Where do I get the link?</summary>
          <p><b>Google:</b> calendar.google.com → Settings → pick the calendar → Integrate calendar → <b>Secret address in iCal format</b>.</p>
          <p><b>Apple (iCloud):</b> on iPhone Calendar → Calendars → (i) next to the calendar → turn on <b>Public Calendar</b> → Share Link. It starts with webcal://.</p>
          <p><b>School:</b> paste the .ics link from the timetable website.</p>
          <p><b>Arnes učilnice / Moodle deadlines:</b> Koledar → <b>Izvozi koledar</b> (Export calendar) → Events to export: <b>All courses</b> (Vsi predmeti) → Time period: <b>Recent and next 60 days</b> → <b>Get calendar URL</b>, and copy the link. It is detected automatically and its deadlines land in Tasks, where you tick them off.</p>
          <p className="small muted">The link works like a password: anyone who has it can see the calendar. Here it is stored only under your account and never shown to others. Events refresh every 10 minutes.</p>
        </details>
      </section>

      <section className="card">
        <h2>Phone notifications</h2>
        <Obvestila />
      </section>

      <section className="card">
        <h2>Profile</h2>
        {me && (
          <>
            <p className="muted small">Username: {me.username}</p>
            <form
              className="row2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name"));
                run("name", async () => {
                  setMe(await api<Me>("/api/me", "PATCH", { name }));
                  say("name", "Saved.");
                });
              }}
            >
              <label htmlFor="pname">Name</label>
              <input id="pname" name="name" defaultValue={me.name} maxLength={60} required />
              <button className="btn" disabled={busy === "name"}>Save</button>
            </form>
            {note("name")}
            <form
              className="row2"
              onSubmit={(e) => {
                e.preventDefault();
                const place = String(new FormData(e.currentTarget).get("place"));
                run("place", async () => {
                  const m = await api<Me>("/api/me", "PATCH", { place });
                  setMe(m);
                  say("place", `Weather for: ${m.place}.`);
                });
              }}
            >
              <label htmlFor="place">Place for weather</label>
              <input id="place" name="place" defaultValue={me.place} maxLength={80} required />
              <button className="btn" disabled={busy === "place"}>Save</button>
            </form>
            {note("place")}
          </>
        )}
      </section>

      <section className="card">
        <h2>Password</h2>
        <form
          className="stackform"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = Object.fromEntries(new FormData(form).entries());
            run("pw", async () => {
              await api("/api/me", "PATCH", f);
              form.reset();
              say("pw", "Password changed.");
            });
          }}
        >
          <label htmlFor="oldPassword">Current password</label>
          <input id="oldPassword" name="oldPassword" type="password" autoComplete="current-password" required />
          <label htmlFor="newPassword">New password (at least 8 characters)</label>
          <input id="newPassword" name="newPassword" type="password" autoComplete="new-password" minLength={8} required />
          <button className="btn" disabled={busy === "pw"}>Change password</button>
          {note("pw")}
        </form>
      </section>

      <section className="card">
        <h2>Account</h2>
        <button
          className="btn"
          onClick={() =>
            run("out", async () => {
              await api("/api/auth/logout", "POST");
              location.href = "/login";
            })
          }
        >
          Sign out
        </button>
        <details className="help danger">
          <summary>Delete account</summary>
          <form
            className="stackform"
            onSubmit={(e) => {
              e.preventDefault();
              const password = String(new FormData(e.currentTarget).get("password"));
              run("del", async () => {
                await api("/api/me", "DELETE", { password });
                location.href = "/login";
              });
            }}
          >
            <p className="small">Deletes your account and all calendars, events, tasks and notes. This can’t be undone.</p>
            <label htmlFor="delpw">Password to confirm</label>
            <input id="delpw" name="password" type="password" autoComplete="current-password" required />
            <button className="btn danger" disabled={busy === "del"}>Delete account for good</button>
            {note("del")}
          </form>
        </details>
      </section>
    </div>
  );
}
