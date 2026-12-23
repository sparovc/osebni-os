"use client";

import { useEffect, useState } from "react";
import { quickScript } from "@/lib/quickScript";

type State = { key: { made: string | null; used: string | null } | null };

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
    : "never";

async function api(method: string): Promise<State & { secret?: string }> {
  const r = await fetch("/api/quick/setup", { method });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = "/login";
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j;
}

const SAY = [
  "call mum tomorrow at 5",
  "coffee 2,50 €",
  "buy milk, eggs and bread",
  "dinner with Nik on Friday at 7 pm",
  "note: gift idea for Ana",
  "oddaj seminarsko do petka",
];

/**
 * Settings → Widgets → Quick add: an add key and a Scriptable script, so a line typed, dictated, shared or said to
 * Siri lands in Personal OS. The key can only add; it is shown once, inside the script (only its hash is kept).
 */
export default function QuickAddSettings() {
  const [st, setSt] = useState<State | null>(null);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [site, setSite] = useState("");

  useEffect(() => {
    setSite(location.origin);
    api("GET").then(setSt).catch(() => {});
  }, []);

  const script = secret
    ? quickScript({
        site,
        key: secret,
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
      if (st?.key && !confirm("Make a new add key? The old script and shortcuts stop adding until you paste the new key.")) return;
      const j = await api("POST");
      setSt(j);
      setSecret(j.secret ?? "");
    });

  const off = () =>
    run(async () => {
      if (!confirm("Turn quick add off? The script and shortcuts stop adding.")) return;
      setSt(await api("DELETE"));
      setSecret("");
      setMsg({ text: "Quick add turned off." });
    });

  const copy = (text: string, done: string) =>
    run(async () => {
      await navigator.clipboard.writeText(text);
      setMsg({ text: done });
    });

  return (
    <section className="card" id="set-quick">
      <h2>Quick add with Siri</h2>
      <p className="muted small">
        Add a task, an event, a note, an expense or something to buy from your iPhone without opening the site: type
        it, say it to Siri or share text to it, and the AI works out what it is. It uses its own key, which can only
        add things.
      </p>
      {st?.key && (
        <p className="small">
          Add key made {when(st.key.made)} · last used {when(st.key.used)}
        </p>
      )}

      {secret ? (
        <div className="wg-ready">
          <p>
            <b>Your add script is ready.</b> It holds your add key, which is shown only now: copy it before you close
            Settings.
          </p>
          <div className="wg-btns">
            <button className="btn add" onClick={() => copy(script, "Script copied. Paste it into a new script in Scriptable.")} disabled={busy}>
              Copy script
            </button>
          </div>
          <details className="help">
            <summary>Show the script</summary>
            <textarea className="wg-code" readOnly value={script} rows={8} onFocus={(e) => e.currentTarget.select()} />
          </details>
          <details className="help">
            <summary>Without Scriptable: a shortcut only</summary>
            <ol className="wg-steps">
              <li>In the Shortcuts app tap +, then add the action Dictate Text (set its language to the one you speak).</li>
              <li>
                Add Get Contents of URL. URL: <code>{site}/api/quick</code>. Tap Show More: Method POST; under Headers add
                Authorization with the value from the button below; Request Body JSON with a Text field named{" "}
                <code>text</code> set to Dictated Text.
              </li>
              <li>
                Add Get Dictionary Value: Value for <code>said</code> in Contents of URL. Then add Speak Text with that
                Dictionary Value.
              </li>
              <li>Name the shortcut Add to OS and say “Hey Siri, Add to OS”.</li>
            </ol>
            <div className="wg-btns">
              <button className="btn" onClick={() => copy(`Bearer ${secret}`, "Copied. Paste it as the Authorization value.")} disabled={busy}>
                Copy Authorization value
              </button>
            </div>
          </details>
        </div>
      ) : (
        <div className="wg-btns">
          <button className="btn" onClick={make} disabled={busy || !st}>
            {st?.key ? "New add key and script" : "Make add script"}
          </button>
          {st?.key && (
            <button className="btn ghost" onClick={off} disabled={busy}>
              Turn quick add off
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
        <summary>How to set it up</summary>
        <ol className="wg-steps">
          <li>
            Install{" "}
            <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noreferrer">
              Scriptable
            </a>{" "}
            (free) if you don&apos;t have it yet.
          </li>
          <li>Here, tap Make add script, then Copy script.</li>
          <li>
            In Scriptable, tap +, paste, then tap the title at the top and name it Add to OS. Tap ▶ to try it: type, or tap
            the mic on the keyboard and speak.
          </li>
          <li>
            For Siri, make a shortcut in the Shortcuts app: tap +, add Dictate Text, then Scriptable&apos;s Run Script
            (script Add to OS, Parameter: Dictated Text), then Speak Text with the Script Result. Name it Add to OS and
            say “Hey Siri, Add to OS”.
          </li>
          <li>Optional: put that shortcut on the Home Screen, the Action button or Back Tap.</li>
        </ol>
        <p className="small muted">
          From another app you can share text to it: Share, Run Script, Add to OS. With no connection, the script keeps
          what you said on the phone and sends it the next time. Things are saved right away; change or delete them on
          the site. Up to 40 adds an hour.
        </p>
      </details>

      <details className="help">
        <summary>What you can say</summary>
        <ul className="wg-steps">
          {SAY.map((s) => (
            <li key={s}>
              <i>{s}</i>
            </li>
          ))}
        </ul>
        <p className="small muted">
          English or Slovenian. Tasks and events land in Tasks and the calendar, expenses in Budget (in one of your
          categories when it fits), things to buy on the shopping list in Kitchen, notes in Notes.
        </p>
      </details>
    </section>
  );
}
