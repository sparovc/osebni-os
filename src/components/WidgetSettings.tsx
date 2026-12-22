"use client";

import { useEffect, useState } from "react";
import { LOOKS, currentLook, isLook, type LookId, type Mode } from "@/lib/looks";
import { widgetScript } from "@/lib/widgetScript";

type State = { key: { made: string | null; used: string | null } | null; badge: boolean };

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "never";

async function api(method: string, data?: unknown): Promise<State & { secret?: string }> {
  const r = await fetch("/api/widget/setup", {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = "/login";
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}

/**
 * Settings → Widgets: a personal key and a Scriptable script for iPhone Home and Lock Screen widgets, and the
 * count of tasks due on the app's icon. The key is shown once (only its hash is kept), inside the script.
 */
export default function WidgetSettings() {
  const [st, setSt] = useState<State | null>(null);
  const [secret, setSecret] = useState("");
  const [look, setLook] = useState<{ look: LookId; mode: Mode }>({ look: "classic", mode: "auto" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  useEffect(() => {
    setLook(currentLook());
    api("GET").then(setSt).catch(() => {});
  }, []);

  const script = secret
    ? widgetScript({
        site: location.origin,
        key: secret,
        look: look.look,
        mode: look.mode,
        made: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date()),
      })
    : "";

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  const make = () =>
    run(async () => {
      if (st?.key && !confirm("Make a new key? Widgets with the old script stop updating until you paste the new one.")) return;
      const j = await api("POST");
      setSt(j);
      setSecret(j.secret ?? "");
    });

  const off = () =>
    run(async () => {
      if (!confirm("Turn the widget key off? Your widgets stop updating.")) return;
      setSt(await api("DELETE"));
      setSecret("");
      setMsg({ text: "Widget key turned off." });
    });

  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(script);
      setMsg({ text: "Script copied. Paste it into a new script in Scriptable." });
    });

  const badge = (on: boolean) =>
    run(async () => {
      setSt(await api("PATCH", { badge: on }));
      localStorage.setItem("oos-badge", on ? "1" : "0");
      const n = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
      if (!on) await n.clearAppBadge?.().catch(() => {});
      setMsg({ text: on ? "The app's icon shows how many tasks are due." : "No number on the app's icon." });
    });

  return (
    <section className="card" id="set-widgets">
      <h2>Home screen widgets</h2>
      <p className="muted small">
        On iPhone, the free Scriptable app puts Personal OS on your Home Screen and Lock Screen: the next events, tasks
        due, weather and what&apos;s left of the budget, in this device&apos;s look.
      </p>
      {st?.key && (
        <p className="small">
          Widget key made {when(st.key.made)} · last used {when(st.key.used)}
        </p>
      )}

      {secret ? (
        <div className="wg-ready">
          <p>
            <b>Your script is ready.</b> It holds your key, which is shown only now: copy it before you close Settings.
          </p>
          <label htmlFor="wg-look">Look of the widget</label>
          <select
            id="wg-look"
            value={look.look}
            onChange={(e) => isLook(e.target.value) && setLook({ ...look, look: e.target.value })}
          >
            {LOOKS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <div className="wg-btns">
            <button className="btn add" onClick={copy} disabled={busy}>
              Copy script
            </button>
          </div>
          <details className="help">
            <summary>Show the script</summary>
            <textarea className="wg-code" readOnly value={script} rows={8} onFocus={(e) => e.currentTarget.select()} />
          </details>
        </div>
      ) : (
        <div className="wg-btns">
          <button className="btn" onClick={make} disabled={busy || !st}>
            {st?.key ? "New key and script" : "Make widget script"}
          </button>
          {st?.key && (
            <button className="btn ghost" onClick={off} disabled={busy}>
              Turn key off
            </button>
          )}
        </div>
      )}
      {msg && (
        <p className={msg.err ? "err" : "ok"} role="status">
          {msg.text}
        </p>
      )}

      <details className="help">
        <summary>How to add a widget</summary>
        <ol className="wg-steps">
          <li>
            Install{" "}
            <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noreferrer">
              Scriptable
            </a>{" "}
            (free) from the App Store.
          </li>
          <li>Here, tap Make widget script, then Copy script.</li>
          <li>In Scriptable, tap +, paste, then tap the title at the top and name it Personal OS.</li>
          <li>
            Home Screen: touch and hold an empty spot, tap Edit, then Add Widget, pick Scriptable and a size. Touch and
            hold the new widget, tap Edit Widget and pick the script Personal OS.
          </li>
          <li>
            Lock Screen: touch and hold it, tap Customize, then Lock Screen, tap the widget row and pick Scriptable.
          </li>
          <li>
            Optional: in Edit Widget, the Parameter <i>schedule</i>, <i>tasks</i>, <i>weather</i> or <i>budget</i> shows
            only that.
          </li>
        </ol>
        <p className="small muted">
          iOS decides when a widget refreshes, about every 15 to 30 minutes, and again when an event starts. Tapping a
          widget opens the site in Safari. With no connection, the widget keeps the last data and says so.
        </p>
      </details>

      <label className="check">
        <input type="checkbox" checked={st?.badge ?? true} onChange={(e) => badge(e.target.checked)} disabled={busy || !st} />
        Number of tasks due on the app&apos;s icon
      </label>
      <p className="small muted">For the app added to the Home Screen, when its notifications are on.</p>
    </section>
  );
}
