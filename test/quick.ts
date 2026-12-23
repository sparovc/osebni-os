// Runs the quick add script in a strict stand-in for Scriptable: only members checked on docs.scriptable.app
// (Request, Alert, FileManager, args, config, Script, Safari) exist, and anything else throws.
import assert from "node:assert/strict";
import { QUICK_SCRIPT_VERSION, quickScript } from "../src/lib/quickScript";

const SITE = "https://os.example.test";
const KEY = "oosq_" + "A".repeat(32);

/** An object that throws on any member it does not have, so the script can't lean on made-up API. */
function strict<T extends object>(name: string, o: T, settable: string[] = []): T {
  return new Proxy(o, {
    get(t, k) {
      if (typeof k === "symbol" || k === "then") return Reflect.get(t, k);
      if (!(k in t)) throw new Error(`${name}.${String(k)} is not in Scriptable's API`);
      return Reflect.get(t, k);
    },
    set(t, k, v) {
      if (typeof k === "symbol" || !settable.includes(k)) throw new Error(`${name}.${String(k)} can't be set`);
      return Reflect.set(t, k, v);
    },
  });
}

type Answer = { status: number; json: unknown } | "offline";
type Sent = { url: string; method: string; headers: Record<string, string>; body: { text: string }; timeout: number };
type Opts = {
  param?: unknown;
  plain?: string[];
  query?: Record<string, string>;
  inApp?: boolean;
  /** Each alert's chosen button (index, -1 = cancel) and, for the ask, what is typed. */
  taps?: { button: number; typed?: string }[];
  answer?: (text: string, n: number) => Answer;
  files?: Map<string, string>;
};

async function run(o: Opts = {}) {
  const sent: Sent[] = [];
  const alerts: { title: string; message: string; actions: string[]; fields: string[] }[] = [];
  const opened: string[] = [];
  const files = o.files ?? new Map<string, string>();
  const taps = [...(o.taps ?? [])];
  let output: unknown;
  let completed = false;
  const answer = o.answer ?? ((t) => ({ status: 200, json: { ok: true, said: `Added ${t}.`, script: QUICK_SCRIPT_VERSION } }));

  class Request {
    url: string;
    method = "GET";
    headers: Record<string, string> = {};
    body: unknown = null;
    timeoutInterval = 60;
    response: Record<string, unknown> | null = null;
    constructor(url: string) {
      this.url = url;
      return strict("Request", this, ["method", "headers", "body", "timeoutInterval"]);
    }
    async loadString() {
      assert.ok(this.url.startsWith("https://"), this.url);
      const text = JSON.parse(String(this.body)).text;
      sent.push({ url: this.url, method: this.method, headers: this.headers, body: JSON.parse(String(this.body)), timeout: this.timeoutInterval });
      const a = answer(text, sent.length);
      if (a === "offline") throw new Error("The Internet connection appears to be offline.");
      Object.defineProperty(this, "response", { value: { statusCode: a.status, url: this.url } });
      return JSON.stringify(a.json);
    }
  }
  class Alert {
    title = "";
    message = "";
    actions: string[] = [];
    fields: string[] = [];
    st = { typed: "" };
    constructor() {
      return strict("Alert", this, ["title", "message"]);
    }
    addTextField(placeholder: string, text: string) {
      this.fields.push(placeholder + "|" + text);
    }
    addAction(t: string) {
      this.actions.push(t);
    }
    addCancelAction(t: string) {
      this.actions.push("cancel:" + t);
    }
    async presentAlert() {
      alerts.push({ title: this.title, message: this.message, actions: [...this.actions], fields: [...this.fields] });
      const tap = taps.shift();
      assert.ok(tap, `no tap planned for alert “${this.title}”`);
      this.st.typed = tap.typed ?? "";
      return tap.button;
    }
    textFieldValue(i: number) {
      assert.equal(i, 0);
      return this.st.typed;
    }
  }
  const fm = strict("FileManager", {
    documentsDirectory: () => "/docs",
    joinPath: (a: string, b: string) => a + "/" + b,
    fileExists: (p: string) => files.has(p),
    readString: (p: string) => files.get(p) ?? null,
    writeString: (p: string, s: string) => void files.set(p, s),
    remove: (p: string) => void files.delete(p),
  });
  const env = {
    Request,
    Alert,
    FileManager: strict("FileManager", { local: () => fm }),
    args: strict("args", { shortcutParameter: o.param ?? null, plainTexts: o.plain ?? [], queryParameters: o.query ?? {}, widgetParameter: null }),
    config: strict("config", { runsInApp: o.inApp ?? false, runsWithSiri: !o.inApp, runsInWidget: false, runsInAccessoryWidget: false, runsFromHomeScreen: false, runsInActionExtension: false, runsInNotification: false, widgetFamily: null }),
    Script: strict("Script", {
      setShortcutOutput: (v: unknown) => void (output = v),
      complete: () => void (completed = true),
      name: () => "Add to OS",
    }),
    Safari: strict("Safari", { open: (u: string) => void opened.push(u) }),
  };
  const src = quickScript({ site: SITE + "/", key: KEY, made: "23 Dec 2026" });
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  await new AsyncFunction(...Object.keys(env), '"use strict";\n' + src)(...Object.values(env));
  assert.equal(taps.length, 0, "every planned tap was used");
  return { sent, alerts, opened, files, output: String(output ?? ""), completed };
}

const QUEUE = "/docs/personal-os-quick-queue.json";

void (async () => {
  const src = quickScript({ site: SITE + "/", key: KEY, made: "23 Dec 2026" });
  assert.ok(!/__[A-Z]+__/.test(src), "every placeholder is filled");
  assert.ok(src.includes(`const SITE = "${SITE}";`) && src.includes(`const KEY = "${KEY}";`) && src.includes(`const VERSION = ${QUICK_SCRIPT_VERSION};`));

  // From a shortcut (Siri): sends once, says what was added, no alerts.
  let r = await run({ param: "coffee 2,50 €" });
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0], {
    url: SITE + "/api/quick",
    method: "POST",
    headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json", "X-Quick-Script": String(QUICK_SCRIPT_VERSION) },
    body: { text: "coffee 2,50 €" },
    timeout: 25,
  });
  assert.equal(r.output, "Added coffee 2,50 €.");
  assert.equal(r.alerts.length, 0);
  assert.ok(r.completed);

  // A dictionary or a list from Shortcuts, the share sheet and a link.
  assert.equal((await run({ param: { text: "milk" } })).sent[0].body.text, "milk");
  assert.equal((await run({ param: ["milk", "eggs"] })).sent[0].body.text, "milk, eggs");
  assert.equal((await run({ plain: ["note: idea"] })).sent[0].body.text, "note: idea");
  assert.equal((await run({ query: { text: "call mum" } })).sent[0].body.text, "call mum");

  // Nothing given outside the app: no request, a hint.
  r = await run({});
  assert.equal(r.sent.length, 0);
  assert.ok(r.output.startsWith("Nothing to add."), r.output);

  // In the app: asks, adds, then "Open the site".
  r = await run({ inApp: true, taps: [{ button: 0, typed: " buy milk " }, { button: 1 }] });
  assert.equal(r.sent[0].body.text, "buy milk");
  assert.equal(r.alerts[0].title, "Add to Personal OS");
  assert.equal(r.alerts[0].fields.length, 1);
  assert.deepEqual(r.alerts[1], { title: "Added", message: "Added buy milk.", actions: ["Add another", "Open the site", "cancel:Done"], fields: [] });
  assert.deepEqual(r.opened, [SITE + "/"]);

  // "Add another" asks again; cancel ends it without sending.
  r = await run({ inApp: true, taps: [{ button: 0, typed: "a" }, { button: 0 }, { button: 0, typed: "b" }, { button: -1 }] });
  assert.deepEqual(r.sent.map((s) => s.body.text), ["a", "b"]);
  r = await run({ inApp: true, taps: [{ button: -1, typed: "never" }] });
  assert.equal(r.sent.length, 0);

  // No connection: kept on the phone, sent first next time, in order.
  const files = new Map<string, string>();
  r = await run({ param: "coffee 2 €", files, answer: () => "offline" });
  assert.deepEqual(JSON.parse(files.get(QUEUE)!), ["coffee 2 €"]);
  assert.ok(r.output.includes("No connection") && r.output.includes("Kept it on the phone"), r.output);
  r = await run({ param: "milk", files, answer: () => "offline" });
  assert.deepEqual(JSON.parse(files.get(QUEUE)!), ["coffee 2 €", "milk"]);
  assert.ok(r.output.includes("Kept 2 on the phone"), r.output);
  r = await run({ param: "bread", files });
  assert.deepEqual(r.sent.map((s) => s.body.text), ["coffee 2 €", "milk", "bread"]);
  assert.equal(r.output, "From before: Added coffee 2 €. From before: Added milk. Added bread.");
  assert.ok(!files.has(QUEUE), "the queue is cleared");

  // The site is down half way: what's left stays.
  r = await run({ param: "c", files: new Map([[QUEUE, JSON.stringify(["a", "b"])]]), answer: (t) => (t === "a" ? { status: 200, json: { said: "Added a." } } : { status: 503, json: {} }) });
  assert.deepEqual(JSON.parse(r.files.get(QUEUE)!), ["b", "c"]);
  assert.ok(r.output.startsWith("From before: Added a. No connection"), r.output);
  // A broken queue file doesn't stop the script.
  r = await run({ param: "x", files: new Map([[QUEUE, "{broken"]]) });
  assert.deepEqual(r.sent.map((s) => s.body.text), ["x"]);

  // A replaced key: the server's sentence, and the line waits for the new script.
  r = await run({ param: "milk", answer: () => ({ status: 401, json: { ok: false, said: "This add key doesn't work any more." } }) });
  assert.equal(r.output, "This add key doesn't work any more.");
  assert.deepEqual(JSON.parse(r.files.get(QUEUE)!), ["milk"]);
  // Too many in an hour: kept, with the server's words.
  r = await run({ param: "milk", answer: () => ({ status: 429, json: { said: "That's a lot of adds for one hour." } }) });
  assert.ok(r.output.startsWith("That's a lot of adds for one hour.") && r.output.includes("Kept it"), r.output);
  // Not understood: said, not kept.
  r = await run({ param: "hmm", answer: () => ({ status: 422, json: { said: "I couldn't tell what to add." } }) });
  assert.equal(r.output, "I couldn't tell what to add.");
  assert.ok(!r.files.has(QUEUE));
  // A newer script on the site.
  r = await run({ param: "x", answer: () => ({ status: 200, json: { said: "Added x.", script: QUICK_SCRIPT_VERSION + 1 } }) });
  assert.ok(r.output.endsWith("A newer add script is ready in Settings → Quick add."), r.output);

  // The strict stand-in itself catches made-up members.
  await assert.rejects(() => run({ param: "x", answer: () => ({ status: 200, json: null }) }).then(() => {
    const req = new (class { constructor() { return strict("Request", {}, []); } })() as Record<string, unknown>;
    return req.loadJSONs;
  }));

  console.log("Hiter vnos (skripta): OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
