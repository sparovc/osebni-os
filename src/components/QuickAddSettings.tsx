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

/** What the Siri shortcut is called, and what you say to Siri. */
const NAME = "Add to OS";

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
            <p className="small muted">
              Works the same with Siri and by typing, but with no connection what you said is lost.
            </p>
            <ol className="wg-steps">
              <li>
                In the Shortcuts app tap +, then add <b>Choose from Menu</b> with the choices Speak and Type: under
                Speak <b>Dictate Text</b>, under Type <b>Ask for Input</b> (Text, “What should I add?”).
              </li>
              <li>
                Below End Menu, add <b>Get Contents of URL</b>. URL: <code>{site}/api/quick</code>. Tap the arrow to see
                more: Method POST; under Headers add <code>Authorization</code> with the value from the button below;
                Request Body JSON with a Text field named <code>text</code> set to Menu Result.
              </li>
              <li>
                Add <b>Get Dictionary Value</b>: Value for <code>said</code> in Contents of URL. Then add{" "}
                <b>Speak Text</b> with that Dictionary Value.
              </li>
              <li>Name the shortcut {NAME} and say “Hey Siri, {NAME}”.</li>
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

      <details className="help" open={Boolean(secret)}>
        <summary>How to set it up</summary>
        <h3 className="qa-h">1. The script in Scriptable</h3>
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
            In Scriptable, tap +, paste, then tap the title at the top and name it <b>Add to OS</b>. Tap ▶ to try it.
          </li>
        </ol>

        <h3 className="qa-h">2. One shortcut: speak or type</h3>
        <p className="small muted">
          The shortcut asks whether you want to speak or type. Speak sends what you dictate straight to the script; Type
          opens the script&apos;s own box in Scriptable.
        </p>
        <ol className="wg-steps">
          <li>Open the Shortcuts app and tap + at the top right.</li>
          <li>
            Tap Search Actions (Add Action), type <i>Choose from Menu</i> and tap it. Tap the prompt and write{" "}
            <i>Add to Personal OS</i>. Name the two choices <b>Speak</b> and <b>Type</b>.
          </li>
          <li>
            Under <b>Speak</b> (drag each action there): <i>Dictate Text</i> (Stop Listening: After Pause), then
            Scriptable&apos;s <i>Run</i> action with the saved script <b>Add to OS</b>. In <b>Input Type</b> pick{" "}
            <b>Text</b> from the list, then tap <b>Add New Item</b> below it and put <b>Dictated Text</b> there. Turn{" "}
            <b>Show When Run</b> and <b>Open When Run</b> off. Then add <i>Show Content</i> with the Script Result.
          </li>
          <li>
            Under <b>Type</b>: one more <i>Run</i> with the saved script <b>Add to OS</b>, Input Type <b>None</b>, and{" "}
            <b>Open When Run</b> on. Scriptable opens a box where you type (or tap the mic) and tap Add.
          </li>
          <li>Leave nothing below End Menu.</li>
          <li>
            Tap the name at the top, choose Rename and write <b>{NAME}</b>. That is what you say to Siri. Tap Done.
          </li>
        </ol>
        <p className="small muted">
          Siri asks “Which one?” (None, Text, Numbers…) when Input Type holds a variable instead of a choice from its
          list. Older Scriptable versions call the action Run Script, with one Parameter field: put Dictated Text
          there.
        </p>
        <ol className="qa-flow" aria-label="The finished shortcut">
          <li>
            <b>Choose from Menu</b>
            <span>Add to Personal OS · Speak · Type</span>
          </li>
          <li>
            <b>Speak: Dictate Text → Run → Show Content</b>
            <span>Add to OS · Input Type: Text · Add New Item: Dictated Text · Show and Open When Run off · Script Result</span>
          </li>
          <li>
            <b>Type: Run</b>
            <span>Add to OS · Input Type: None · Open When Run on</span>
          </li>
        </ol>

        <h3 className="qa-h">3. Use it</h3>
        <ul className="wg-steps">
          <li>
            <b>By voice:</b> “Hey Siri, {NAME}”, then “Speak”, then what to add. If Siri doesn&apos;t find the
            shortcut, say “Hey Siri, run {NAME}”.
          </li>
          <li>
            <b>By tapping:</b> tap the shortcut and pick Speak or Type (Type opens Scriptable). To have it at hand: in Shortcuts, touch and
            hold it, Share, Add to Home Screen; or put it on the Action button, in Control Centre or on Back Tap
            (Settings, Accessibility, Touch, Back Tap).
          </li>
          <li>
            <b>From another app:</b> select text, Share, Run Script, Add to OS.
          </li>
        </ul>
        <p className="small muted">
          If your iPhone is in another language, the actions have translated names. With no connection, the script keeps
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
