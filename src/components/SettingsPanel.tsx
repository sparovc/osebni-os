"use client";

import { useEffect, useState } from "react";
import Obvestila from "@/components/Obvestila";
import { NewsSettings } from "@/components/News";
import LookPicker from "@/components/LookPicker";
import WidgetSettings from "@/components/WidgetSettings";
import QuickAddSettings from "@/components/QuickAddSettings";
import { APP_VERSION } from "@/lib/version";

type Me = { username: string; name: string; place: string };
type Cal = {
  id: string;
  name: string;
  color: string;
  host: string;
  kind?: string;
  localTimes?: boolean;
};
type Rule = {
  id: string;
  type: "one" | "series" | "match";
  value: string;
  label: string;
};
const RULE_TEXT = {
  one: "One event",
  series: "Series",
  match: "Title contains",
} as const;
const SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "look", label: "Look" },
  { id: "calendars", label: "Calendars" },
  { id: "notifications", label: "Reminders" },
  { id: "widgets", label: "Widgets" },
  { id: "quick", label: "Quick add" },
  { id: "news", label: "News" },
  { id: "account", label: "Account" },
];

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

/** Every setting, as sections; used by the drawer over the dashboard and by the /settings page. */
export default function SettingsPanel({
  at,
  onboarding,
}: {
  at?: string;
  onboarding?: boolean;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [cals, setCals] = useState<Cal[]>([]);
  const [msg, setMsg] = useState<{
    k: string;
    text: string;
    err?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [deadlines, setDeadlines] = useState(false);
  const [rules, setRules] = useState<Rule[]>([]);

  useEffect(() => {
    setIsNew(
      Boolean(onboarding) && new URLSearchParams(location.search).has("new"),
    );
    api<Me>("/api/me")
      .then(setMe)
      .catch(() => {});
    api<Cal[]>("/api/calendars")
      .then(setCals)
      .catch(() => {});
    api<Rule[]>("/api/hidden")
      .then(setRules)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open at a section, e.g. the News card's settings button opens "news".
  useEffect(() => {
    if (at)
      document.getElementById(`set-${at}`)?.scrollIntoView({ block: "start" });
  }, [at]);

  const say = (k: string, text: string, err = false) =>
    setMsg({ k, text, err });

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

  const note = (k: string) =>
    msg?.k === k ? (
      <p className={msg.err ? "err" : "ok"} role="status">
        {msg.text}
      </p>
    ) : null;

  return (
    <div className="set-panel">
      <nav className="set-nav" aria-label="Settings sections">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={`#set-${s.id}`}
            className="chip"
            onClick={(e) => {
              e.preventDefault();
              document
                .getElementById(`set-${s.id}`)
                ?.scrollIntoView({ block: "start", behavior: "smooth" });
            }}
          >
            {s.label}
          </a>
        ))}
      </nav>

      {isNew && (
        <section className="card lime">
          <h2>Hi{me?.name ? `, ${me.name}` : ""}!</h2>
          <p>
            To start, link your calendars below and set your place for the
            weather. Then go back to the dashboard.
          </p>
        </section>
      )}

      <section className="card" id="set-profile">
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
              <input
                id="pname"
                name="name"
                defaultValue={me.name}
                maxLength={60}
                required
              />
              <button className="btn" disabled={busy === "name"}>
                Save
              </button>
            </form>
            {note("name")}
            <form
              className="row2"
              onSubmit={(e) => {
                e.preventDefault();
                const place = String(
                  new FormData(e.currentTarget).get("place"),
                );
                run("place", async () => {
                  const m = await api<Me>("/api/me", "PATCH", { place });
                  setMe(m);
                  say("place", `Weather for: ${m.place}.`);
                });
              }}
            >
              <label htmlFor="place">Place for weather</label>
              <input
                id="place"
                name="place"
                defaultValue={me.place}
                maxLength={80}
                required
              />
              <button className="btn" disabled={busy === "place"}>
                Save
              </button>
            </form>
            <p className="small muted">
              A town name finds its centre. For your exact home, stand at home
              and use your location, or type coordinates such as “46.30, 14.33”.
              The position is kept only in your account and is used for weather,
              maps and nearby traffic.
            </p>
            <button
              type="button"
              className="btn ghost"
              disabled={busy === "place"}
              onClick={() => {
                const label =
                  (
                    document.getElementById("place") as HTMLInputElement | null
                  )?.value.trim() || me.place;
                run("place", async () => {
                  if (!("geolocation" in navigator))
                    throw new Error("This browser can't share its location.");
                  const pos = await new Promise<GeolocationPosition>((ok, no) =>
                    navigator.geolocation.getCurrentPosition(
                      ok,
                      () => no(new Error("Location was not shared.")),
                      {
                        enableHighAccuracy: true,
                        timeout: 20000,
                      },
                    ),
                  );
                  const m = await api<Me>("/api/me", "PATCH", {
                    lat: pos.coords.latitude,
                    lon: pos.coords.longitude,
                    label,
                  });
                  setMe(m);
                  say(
                    "place",
                    `Exact location saved for ${m.place} (±${Math.round(pos.coords.accuracy)} m).`,
                  );
                });
              }}
            >
              Use my current location
            </button>
            {note("place")}
          </>
        )}
      </section>

      <LookPicker />

      <section className="card" id="set-calendars">
        <h2>Calendars</h2>
        {cals.length === 0 && <p className="muted">No calendars linked yet.</p>}
        <ul className="list">
          {cals.map((c) => (
            <li key={c.id}>
              <span className="swatch" style={{ background: c.color }} />
              <span className="what">
                {c.name}
                <small>
                  {c.kind === "tasks"
                    ? `${c.host} · deadlines → Tasks`
                    : c.host}
                </small>
                <label
                  className="small cal-local"
                  title="Use this if the calendar's times show 1–2 hours late or early here."
                >
                  <input
                    type="checkbox"
                    checked={!!c.localTimes}
                    disabled={busy === c.id}
                    onChange={(e) => {
                      const v = e.target.checked;
                      run(c.id, async () => {
                        await api(`/api/calendars/${c.id}`, "PATCH", {
                          localTimes: v,
                        });
                        setCals((l) =>
                          l.map((x) =>
                            x.id === c.id ? { ...x, localTimes: v } : x,
                          ),
                        );
                      });
                    }}
                  />{" "}
                  Times are off by an hour? Read them as local time
                </label>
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
            const file = fd.get("file");
            run("cal", async () => {
              const f: Record<string, unknown> = {
                name: fd.get("name"),
                kind: fd.get("deadlines") ? "tasks" : "events",
              };
              if (file instanceof File && file.size) {
                if (file.size > 2 * 1024 * 1024)
                  throw new Error("The file is too large (max 2 MB).");
                f.ics = await file.text();
                f.fileName = file.name;
                if (
                  !fd.get("deadlines") &&
                  /^PRODID:.*moodle/im.test(String(f.ics).slice(0, 2000))
                )
                  delete f.kind;
              } else if (String(fd.get("url") ?? "").trim())
                f.url = fd.get("url");
              else throw new Error("Paste a link or choose an .ics file.");
              const c = await api<Cal & { upcoming: number }>(
                "/api/calendars",
                "POST",
                f,
              );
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
          <input
            id="cal-name"
            name="name"
            placeholder="e.g. Google, Apple, School"
            required
            maxLength={40}
          />
          <label htmlFor="cal-url">Link (.ics or webcal://)</label>
          <input
            id="cal-url"
            name="url"
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            inputMode="url"
            autoCapitalize="none"
            onChange={(e) =>
              /\/calendar\/export_execute\.php/i.test(e.target.value) &&
              setDeadlines(true)
            }
          />
          <label htmlFor="cal-file">…or upload an .ics file</label>
          <input
            id="cal-file"
            name="file"
            type="file"
            accept=".ics,text/calendar"
          />
          <p className="small muted">
            A file is a snapshot: it doesn’t update, so upload a new one (and
            remove the old) when the calendar changes. A link updates by itself.
          </p>
          <label className="check">
            <input
              type="checkbox"
              name="deadlines"
              checked={deadlines}
              onChange={(e) => setDeadlines(e.target.checked)}
            />
            Deadlines: add its items to Tasks (Moodle, Arnes učilnice)
          </label>
          <button className="btn" disabled={busy === "cal"}>
            {busy === "cal" ? "Checking…" : "Add calendar"}
          </button>
          {note("cal")}
        </form>
        <details className="help">
          <summary>Where do I get the link?</summary>
          <p>
            <b>Google:</b> calendar.google.com → Settings → pick the calendar →
            Integrate calendar → <b>Secret address in iCal format</b>.
          </p>
          <p>
            <b>Apple (iCloud):</b> on iPhone Calendar → Calendars → (i) next to
            the calendar → turn on <b>Public Calendar</b> → Share Link. It
            starts with webcal://.
          </p>
          <p>
            <b>School:</b> paste the .ics link from the timetable website.
          </p>
          <p>
            <b>Outlook / Microsoft 365:</b> outlook.com → Settings → Calendar →{" "}
            <b>Shared calendars</b> → Publish a calendar → Can view all details
            → Publish, then copy the <b>ICS</b> link.
          </p>
          <p>
            <b>Arnes učilnice / Moodle deadlines:</b> Koledar →{" "}
            <b>Izvozi koledar</b> (Export calendar) → Events to export:{" "}
            <b>All courses</b> (Vsi predmeti) → Time period:{" "}
            <b>Recent and next 60 days</b> → <b>Get calendar URL</b>, and copy
            the link. It is detected automatically and its deadlines land in
            Tasks, where you tick them off. If the link is refused (HTTP 403),
            use <b>Export</b> instead to download the .ics file and upload it
            above.
          </p>
          <p className="small muted">
            The link works like a password: anyone who has it can see the
            calendar. Here it is stored only under your account and never shown
            to others. Events refresh every 10 minutes.
          </p>
        </details>
      </section>

      <section className="card" id="set-hidden">
        <h2>Hidden events</h2>
        <p className="small muted">
          Hide one event or a whole series by clicking it in the calendar. Here
          you can also hide every event whose title contains a word, e.g. “2.
          skupina” or “Konzultacije”.
        </p>
        {rules.length === 0 && <p className="muted">Nothing hidden.</p>}
        <ul className="list">
          {rules.map((r) => (
            <li key={r.id}>
              <span className="what">
                {r.label}
                <small>{RULE_TEXT[r.type]}</small>
              </span>
              <button
                className="btn ghost"
                disabled={busy === r.id}
                onClick={() =>
                  run(r.id, async () => {
                    await api(`/api/hidden?id=${r.id}`, "DELETE");
                    setRules((l) => l.filter((x) => x.id !== r.id));
                  })
                }
              >
                Show again
              </button>
            </li>
          ))}
        </ul>
        <form
          className="addrow"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const value = String(new FormData(form).get("match") ?? "").trim();
            run("hide", async () => {
              const r = await api<Rule>("/api/hidden", "POST", {
                type: "match",
                value,
                label: `“${value}”`,
              });
              setRules((l) => [...l.filter((x) => x.id !== r.id), r]);
              form.reset();
              say("hide", `Hidden: events with “${value}” in the title.`);
            });
          }}
        >
          <input
            name="match"
            placeholder="Hide titles containing…"
            aria-label="Hide titles containing"
            minLength={2}
            maxLength={100}
            required
          />
          <button className="btn" disabled={busy === "hide"}>
            Hide
          </button>
        </form>
        {note("hide")}
      </section>

      <section className="card" id="set-notifications">
        <h2>Phone notifications &amp; reminders</h2>
        <Obvestila />
      </section>

      <WidgetSettings />

      <QuickAddSettings />

      <section className="card" id="set-news">
        <h2>News</h2>
        <NewsSettings />
      </section>

      <section className="card" id="set-password">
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
          <input
            id="oldPassword"
            name="oldPassword"
            type="password"
            autoComplete="current-password"
            required
          />
          <label htmlFor="newPassword">
            New password (at least 8 characters)
          </label>
          <input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
          <button className="btn" disabled={busy === "pw"}>
            Change password
          </button>
          {note("pw")}
        </form>
      </section>

      <section className="card" id="set-account">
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
              const password = String(
                new FormData(e.currentTarget).get("password"),
              );
              run("del", async () => {
                await api("/api/me", "DELETE", { password });
                location.href = "/login";
              });
            }}
          >
            <p className="small">
              Deletes your account and all calendars, events, tasks and notes.
              This can’t be undone.
            </p>
            <label htmlFor="delpw">Password to confirm</label>
            <input
              id="delpw"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <button className="btn danger" disabled={busy === "del"}>
              Delete account for good
            </button>
            {note("del")}
          </form>
        </details>
      </section>
      <p className="set-ver">Personal OS {APP_VERSION}</p>
    </div>
  );
}
