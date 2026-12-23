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

/** What the Siri shortcut is called: plain words Siri hears well (not "OS", and not starting with "Add"). */
const NAME = "Brain dump";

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
                In the Shortcuts app tap +, then add <b>Ask for Input</b> (type Text, question “What should I add?”).
              </li>
              <li>
                Add <b>Get Contents of URL</b>. URL: <code>{site}/api/quick</code>. Tap the arrow to see more: Method POST;
                under Headers add <code>Authorization</code> with the value from the button below; Request Body JSON
                with a Text field named <code>text</code> set to Provided Input.
              </li>
              <li>
                Add <b>Get Dictionary Value</b>: Value for <code>said</code> in Contents of URL. Then add{" "}
                <b>Show Content</b> with that Dictionary Value.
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

        <h3 className="qa-h">2. One shortcut for Siri and for typing</h3>
        <p className="small muted">
          The shortcut asks what to add. Said to Siri, Siri asks out loud and you answer by voice; tapped, a box opens
          where you type, or tap the mic on the keyboard to dictate.
        </p>
        <ol className="wg-steps">
          <li>Open the Shortcuts app and tap + at the top right.</li>
          <li>
            Tap Search Actions (Add Action), type <i>Ask for Input</i> and tap it. Leave the type on <b>Text</b>, tap
            the question and write <i>What should I add?</i>
          </li>
          <li>
            Search again for <i>Run Script</i> and pick the one from <b>Scriptable</b>. Tap Script and choose{" "}
            <b>Add to OS</b>. Tap Parameter and choose <b>Provided Input</b> (the answer from Ask for Input). Tap the
            arrow on the action and turn <b>Show When Run</b> off, so Scriptable doesn&apos;t open.
          </li>
          <li>
            Search for <i>Show Content</i> (called Show Result before iOS 26) and add it. It takes the script&apos;s
            answer by itself; if its field is empty, tap it and choose the result of Run Script.
          </li>
          <li>
            Tap the name at the top, choose Rename and write <b>{NAME}</b>. That is what you say to Siri. Tap Done.
          </li>
        </ol>
        <ol className="qa-flow" aria-label="The finished shortcut">
          <li>
            <b>Ask for Input</b>
            <span>Text · What should I add?</span>
          </li>
          <li>
            <b>Run Script</b>
            <span>Scriptable · Add to OS · Parameter: Provided Input · Show When Run off</span>
          </li>
          <li>
            <b>Show Content</b>
            <span>the script&apos;s answer, e.g. “Added the task “Call mum” for tomorrow.”</span>
          </li>
        </ol>

        <p className="small muted">
          Why {NAME}: Siri runs a shortcut when you say its name, and plain words work best. An abbreviation like OS can
          be heard as “iOS”, and a name that starts with Add can be taken for Reminders. Your shortcut is called Add to
          OS? Rename it; the script in Scriptable keeps its name.
        </p>

        <h3 className="qa-h">3. Use it</h3>
        <ul className="wg-steps">
          <li>
            <b>By voice:</b> “Hey Siri, {NAME}”. Siri asks what to add; say it, and Siri tells you what was added. If
            Siri does something else, say “Hey Siri, run {NAME}”, or rename the shortcut to other plain words.
          </li>
          <li>
            <b>By typing:</b> tap the shortcut, type and tap Done (or tap the mic on the keyboard). To have it at hand:
            in Shortcuts, touch and hold it, Share, Add to Home Screen; or put it on the Action button, in Control
            Centre or on Back Tap (Settings, Accessibility, Touch, Back Tap).
          </li>
          <li>
            <b>From another app:</b> select text, Share, Run Script, Add to OS.
          </li>
        </ul>

        <h3 className="qa-h">4. Optional: one press and speak, without Siri</h3>
        <p className="small muted">
          Tapped, the shortcut above opens a box first. For a button that listens straight away, make a second one:
        </p>
        <ol className="wg-steps">
          <li>
            In Shortcuts, touch and hold <b>{NAME}</b> and choose Duplicate. Open the copy and rename it{" "}
            <b>{NAME} voice</b>.
          </li>
          <li>
            Delete Ask for Input. Search for <i>Dictate Text</i>, add it at the top and set Stop Listening to{" "}
            <b>After Pause</b>.
          </li>
          <li>
            In Run Script, tap Parameter and choose <b>Dictated Text</b>.
          </li>
          <li>
            Put it on the Action button (Settings, Action Button, Shortcut) or on Back Tap (Settings, Accessibility,
            Touch, Back Tap). Press, speak, and it is added.
          </li>
        </ol>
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
