"use client";

import { useEffect, useState } from "react";

type State = {
  configured: boolean;
  publicKey: string | null;
  devices: number;
  morningPush: boolean;
  briefHour: number;
  eveningPush: boolean;
  eveningHour: number;
  remindMinutes: number | null;
  taskRemindMinutes: number | null;
};

async function post(data: unknown): Promise<State> {
  const r = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function Obvestila() {
  const [st, setSt] = useState<State | null>(null);
  const [here, setHere] = useState<
    "checking" | "unsupported" | "ios-install" | "blocked" | "off" | "on"
  >("checking");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/push")
      .then((r) => r.json())
      .then(setSt)
      .catch(() => {});
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone =
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as { standalone?: boolean }).standalone === true;
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        setHere(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setHere("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setHere(sub ? "on" : "off");
    })().catch(() => setHere("unsupported"));
  }, []);

  async function act(fn: () => Promise<void>) {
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

  const enable = () =>
    act(async () => {
      if (!st?.publicKey)
        throw new Error("Notifications aren't set up on the server yet.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setHere(perm === "denied" ? "blocked" : "off");
        throw new Error("Notifications need your permission.");
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(st.publicKey),
      });
      setSt(await post({ action: "subscribe", subscription: sub.toJSON() }));
      setHere("on");
      setMsg({ text: "Notifications are on for this device." });
    });

  const disable = () =>
    act(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        setSt(await post({ action: "unsubscribe", endpoint: sub.endpoint }));
        await sub.unsubscribe();
      }
      setHere("off");
    });

  const save = (patch: Partial<State>) =>
    act(async () => {
      if (!st) return;
      const next = { ...st, ...patch };
      setSt(
        await post({
          action: "settings",
          morningPush: next.morningPush,
          briefHour: next.briefHour,
          eveningPush: next.eveningPush,
          eveningHour: next.eveningHour,
          remindMinutes: next.remindMinutes,
          taskRemindMinutes: next.taskRemindMinutes,
        }),
      );
      setMsg({ text: "Saved." });
    });

  if (!st) return <p className="muted">Loading…</p>;
  if (!st.configured)
    return (
      <p className="muted">
        Notifications aren’t set up on the server yet (VAPID keys missing, see
        README).
      </p>
    );

  return (
    <div className="stackform">
      {here === "ios-install" && (
        <p className="small">
          On iPhone, first add the site to your Home Screen (Safari → Share →
          Add to Home Screen), open it from there and come back here.
        </p>
      )}
      {here === "unsupported" && (
        <p className="small muted">
          This browser doesn’t support notifications.
        </p>
      )}
      {here === "blocked" && (
        <p className="small err">
          Notifications are blocked for this site. Allow them in your browser or
          phone settings and reload.
        </p>
      )}
      {(here === "off" || here === "on") && (
        <div className="row-btns">
          {here === "off" ? (
            <button className="btn" onClick={enable} disabled={busy}>
              Turn on notifications on this device
            </button>
          ) : (
            <>
              <button
                className="btn"
                onClick={() =>
                  act(async () => {
                    await post({ action: "test" });
                    setMsg({ text: "Test notification sent." });
                  })
                }
                disabled={busy}
              >
                Send a test notification
              </button>
              <button className="btn ghost" onClick={disable} disabled={busy}>
                Turn off on this device
              </button>
            </>
          )}
        </div>
      )}
      <p className="small muted">
        Devices with notifications on: {st.devices}. Turn them on separately on
        each phone or computer.
      </p>

      <label className="check">
        <input
          type="checkbox"
          checked={st.morningPush}
          onChange={(e) => save({ morningPush: e.target.checked })}
          disabled={busy}
        />
        Morning briefing as a notification
      </label>
      <label htmlFor="brief-hour">Briefing time</label>
      <select
        id="brief-hour"
        value={st.briefHour}
        onChange={(e) => save({ briefHour: Number(e.target.value) })}
        disabled={busy}
      >
        {[5, 6, 7, 8, 9, 10].map((h) => (
          <option key={h} value={h}>{`${h}:00`}</option>
        ))}
      </select>
      <label className="check">
        <input
          type="checkbox"
          checked={st.eveningPush}
          onChange={(e) => save({ eveningPush: e.target.checked })}
          disabled={busy}
        />
        Evening briefing about tomorrow as a notification
      </label>
      <label htmlFor="evening-hour">Evening briefing time</label>
      <select
        id="evening-hour"
        value={st.eveningHour}
        onChange={(e) => save({ eveningHour: Number(e.target.value) })}
        disabled={busy}
      >
        {[17, 18, 19, 20, 21, 22, 23].map((h) => (
          <option key={h} value={h}>{`${h}:00`}</option>
        ))}
      </select>
      <label htmlFor="remind">Reminder before events</label>
      <select
        id="remind"
        value={st.remindMinutes ?? ""}
        onChange={(e) =>
          save({
            remindMinutes:
              e.target.value === "" ? null : Number(e.target.value),
          })
        }
        disabled={busy}
      >
        <option value="">Off</option>
        {[5, 10, 15, 30, 60, 120, 1440].map((m) => (
          <option key={m} value={m}>
            {m >= 1440
              ? "1 day before"
              : m >= 60
                ? `${m / 60} h before`
                : `${m} min before`}
          </option>
        ))}
      </select>
      <p className="small muted">
        You can also set a reminder for one event: open it in the calendar.
      </p>
      <label htmlFor="task-remind">Reminder before tasks</label>
      <select
        id="task-remind"
        value={st.taskRemindMinutes ?? ""}
        onChange={(e) =>
          save({
            taskRemindMinutes:
              e.target.value === "" ? null : Number(e.target.value),
          })
        }
        disabled={busy}
      >
        <option value="">Off</option>
        {[15, 30, 60, 180, 1440].map((m) => (
          <option key={m} value={m}>
            {m >= 1440
              ? "1 day before"
              : m >= 60
                ? `${m / 60} h before`
                : `${m} min before`}
          </option>
        ))}
      </select>
      <p className="small muted">
        A task with a time is reminded before it; one with only a date at 09:00
        that day (the day before for “1 day”).
      </p>
      <p className="small muted">
        On free Vercel the server checks once a day, so without an outside timer
        the briefing arrives early, between 6 and 9. The exact hour, the evening
        briefing and reminders need the outside timer (see README).
      </p>
      {msg && (
        <p className={msg.err ? "err" : "ok"} role="status">
          {msg.text}
        </p>
      )}
    </div>
  );
}
