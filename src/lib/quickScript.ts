/**
 * The Scriptable script for quick add on iPhone: it sends one line (typed, dictated, shared or from a shortcut)
 * to /api/quick with the add key, says what was added, and keeps lines on the phone while there's no connection.
 * Raise the version whenever the script changes, so Settings and the script can say a newer one is out.
 */
export const QUICK_SCRIPT_VERSION = 1;

export function quickScript(o: { site: string; key: string; made: string }) {
  return SCRIPT.replace("__MADE__", o.made)
    .replace("__VERSION__", String(QUICK_SCRIPT_VERSION))
    .replace("__SITE__", JSON.stringify(o.site.replace(/\/+$/, "")))
    .replace("__KEY__", JSON.stringify(o.key));
}

// The script itself. No backticks, backslashes or template placeholders inside, so it can live in this string as it is.
const SCRIPT = `// Personal OS quick add for Scriptable (scriptable.app). Made in Settings → Quick add on __MADE__.
// Keep it private: it holds your add key. The key can only add things, never read them.
// To stop it, turn quick add off in Settings → Quick add.
//
// Ways to use it:
// - Run it here or from a Home Screen shortcut, then type, or tap the mic on the keyboard and speak.
// - Share text to it from another app: Share → Run Script → this script.
// - Siri and typing: in the Shortcuts app make a shortcut with three actions: "Ask for Input" (Text,
//   "What should I add?"), then Scriptable's "Run Script" (this script, Parameter: Provided Input,
//   Show When Run off), then "Show Content" ("Show Result" before iOS 26). Name it "Brain dump"
//   (plain words; Siri hears "OS" as "iOS" and takes names starting with "Add" for Reminders).
//   Say "Hey Siri, Brain dump" and answer, or tap the shortcut and type. For one press and speak, a copy with "Dictate Text" instead of "Ask for Input"
//   (Parameter: Dictated Text) on the Action button. Settings → Quick add has the steps.
// Say things like: "call mum tomorrow at 5", "coffee 2,50 €", "buy milk and eggs",
// "note: gift idea for Ana", "dinner with Nik on Friday at 7 pm".

const SITE = __SITE__;
const KEY = __KEY__;
const VERSION = __VERSION__;
const fm = FileManager.local();
const QUEUE = fm.joinPath(fm.documentsDirectory(), "personal-os-quick-queue.json");

// Lines said while there was no connection, sent first the next time.
function readQueue() {
  try {
    if (fm.fileExists(QUEUE)) {
      const q = JSON.parse(fm.readString(QUEUE));
      if (Array.isArray(q)) return q.filter(function (t) { return typeof t === "string" && t.length > 0; });
    }
  } catch (e) {}
  return [];
}

function writeQueue(q) {
  if (q.length) fm.writeString(QUEUE, JSON.stringify(q.slice(-20)));
  else if (fm.fileExists(QUEUE)) fm.remove(QUEUE);
}

function textOf(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v)) return v.map(textOf).filter(function (t) { return t.length > 0; }).join(", ");
  if (typeof v === "object") return textOf(v.text || v.Text || "");
  return String(v).trim();
}

// Text from a shortcut, the share sheet or a link (scriptable:///run/...?text=...).
function given() {
  return textOf(args.shortcutParameter) || textOf(args.plainTexts) || textOf(args.queryParameters ? args.queryParameters.text : null);
}

async function ask() {
  const a = new Alert();
  a.title = "Add to Personal OS";
  a.message = "A task, an event, a note, an expense or something to buy. To speak, tap the mic on the keyboard.";
  a.addTextField("e.g. coffee 2,50 € or call mum tomorrow at 5", "");
  a.addAction("Add");
  a.addCancelAction("Cancel");
  const i = await a.presentAlert();
  return i === -1 ? "" : textOf(a.textFieldValue(0));
}

// Sends one line. Code 0: no connection, so it stays on the phone.
async function send(text) {
  const r = new Request(SITE + "/api/quick");
  r.method = "POST";
  r.timeoutInterval = 25;
  r.headers = { "Authorization": "Bearer " + KEY, "Content-Type": "application/json", "X-Quick-Script": String(VERSION) };
  r.body = JSON.stringify({ text: text });
  let raw = null;
  try {
    raw = await r.loadString();
  } catch (e) {
    return { code: 0, d: null };
  }
  let d = null;
  try { d = JSON.parse(raw); } catch (e) {}
  const code = r.response && r.response.statusCode ? r.response.statusCode : (d ? 200 : 0);
  return { code: code, d: d };
}

// Sends what waits on the phone and then the new line; returns what to say.
async function addAll(text) {
  const queue = readQueue();
  const all = text ? queue.concat([text]) : queue;
  const out = [];
  let newer = false;
  let added = false;
  for (let i = 0; i < all.length; i++) {
    const old = i < queue.length;
    const r = await send(all[i]);
    if (r.d && r.d.script > VERSION) newer = true;
    if (r.code === 0 || r.code === 429 || r.code >= 500) {
      writeQueue(all.slice(i));
      if (r.code === 429 && r.d && r.d.said) out.push(r.d.said);
      else out.push("No connection to Personal OS.");
      out.push(all.length - i === 1 ? "Kept it on the phone; it goes in the next time you add something." : "Kept " + (all.length - i) + " on the phone; they go in the next time you add something.");
      return { said: out.join(" "), added: added, newer: newer };
    }
    if (r.code === 401) {
      writeQueue(all.slice(i));
      out.push(r.d && r.d.said ? r.d.said : "This add key doesn't work any more. Make a new add script in Settings → Quick add.");
      return { said: out.join(" "), added: added, newer: newer };
    }
    const said = r.d && r.d.said ? r.d.said : "Something went wrong.";
    out.push(old ? "From before: " + said : said);
    if (r.code === 200) added = true;
  }
  writeQueue([]);
  return { said: out.join(" "), added: added, newer: newer };
}

async function main() {
  for (;;) {
    let text = given();
    const asked = !text && config.runsInApp;
    if (asked) text = await ask();
    if (!text && asked) return;
    const r = await addAll(text);
    let said = r.said || "Nothing to add. Run it with text, for example from a shortcut that dictates first.";
    if (r.newer) said = said + " A newer add script is ready in Settings → Quick add.";
    Script.setShortcutOutput(said);
    if (!config.runsInApp) return;
    const a = new Alert();
    a.title = r.added ? "Added" : "Personal OS";
    a.message = said;
    a.addAction("Add another");
    a.addAction("Open the site");
    a.addCancelAction("Done");
    const i = await a.presentAlert();
    if (i === 1) Safari.open(SITE + "/");
    if (i !== 0 || given()) return;
  }
}

await main();
Script.complete();
`;
