"use client";

import { useEffect, useMemo, useState } from "react";
import { AISLES, avoidedIn, scaleLine, type RecipeFields } from "@/lib/kitchen";
import type { Idea, Recipe, ShopItem } from "@/lib/kitchenDb";

type Data = { recipes: Recipe[]; shopping: ShopItem[]; avoid: string; ai: boolean };

async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

/** The list as plain text, grouped by aisle, for sharing or pasting into a chat. */
function listText(items: ShopItem[]) {
  return AISLES.map((a) => {
    const here = items.filter((i) => !i.done && i.aisle === a.id);
    return here.length ? `${a.label}\n${here.map((i) => `- ${i.text}`).join("\n")}` : "";
  })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Kitchen: a shopping list grouped by the parts of the shop, recipes to try (and tried, with a
 * rating) and ideas for what to cook from what's at home.
 */
export default function Kitchen({ part, onPart }: { part: string; onPart: (p: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    send("GET", "/api/kitchen")
      .then(setData)
      .catch((e) => setErr(e.message));
  }, []);

  /** Sends a change; the answer is the whole kitchen. Returns an error message or "". */
  async function act(method: string, body?: unknown, query = ""): Promise<{ error: string; added?: number }> {
    try {
      const j = await send(method, `/api/kitchen${query}`, body);
      setData(j);
      return { error: "", added: j.added };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  if (!data)
    return (
      <section className="card">
        <h2>Kitchen</h2>
        <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
      </section>
    );
  return (
    <div className="single kitchen">
      {part === "recipes" ? (
        <Recipes data={data} act={act} />
      ) : part === "ideas" ? (
        <Ideas data={data} act={act} onList={() => onPart("list")} />
      ) : (
        <ShoppingList data={data} setData={setData} act={act} />
      )}
    </div>
  );
}

type Act = (method: string, body?: unknown, query?: string) => Promise<{ error: string; added?: number }>;

/* ---------- shopping list ---------- */

function ShoppingList({ data, setData, act }: { data: Data; setData: (d: Data) => void; act: Act }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const open = data.shopping.filter((i) => !i.done);
  const done = data.shopping.filter((i) => i.done);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await act("POST", { type: "items", text });
    if (r.error) setMsg(r.error);
    else {
      setMsg(r.added ? "" : "Already on the list.");
      setText("");
    }
  }
  async function toggle(i: ShopItem) {
    // Ticks at once; the server answer follows.
    setData({ ...data, shopping: data.shopping.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)) });
    const r = await act("PATCH", { type: "item", id: i.id, done: !i.done });
    if (r.error) setMsg(r.error);
  }
  async function share() {
    const t = listText(data.shopping);
    try {
      if (navigator.share) await navigator.share({ title: "Shopping list", text: t });
      else {
        await navigator.clipboard.writeText(t);
        setMsg("List copied.");
      }
    } catch {
      // the share sheet was closed
    }
  }

  return (
    <section className="card shop">
      <div className="head">
        <h2>Shopping list · {open.length} to buy</h2>
        {open.length > 0 && (
          <button className="btn ghost" onClick={share}>
            Share
          </button>
        )}
      </div>
      <form className="addrow shop-add" onSubmit={add}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Milk, 6 eggs, bread…"
          aria-label="Add to the shopping list"
          maxLength={2000}
          enterKeyHint="done"
        />
        <button className="btn">Add</button>
      </form>
      {msg && (
        <p className="small muted" role="status">
          {msg}
        </p>
      )}
      {open.length === 0 && (
        <p className="muted small">
          Nothing to buy. Add items above, from a recipe, or type “k: milk, eggs” in the line at the top.
        </p>
      )}
      {AISLES.map((a) => {
        const here = open.filter((i) => i.aisle === a.id);
        if (!here.length) return null;
        return (
          <div key={a.id} className="shop-aisle">
            <h3>{a.label}</h3>
            <ul className="list shop-items">
              {here.map((i) => (
                <ShopRow key={i.id} i={i} onToggle={() => toggle(i)} act={act} />
              ))}
            </ul>
          </div>
        );
      })}
      {done.length > 0 && (
        <details className="shop-done">
          <summary>In the cart · {done.length}</summary>
          <ul className="list shop-items">
            {done.map((i) => (
              <ShopRow key={i.id} i={i} onToggle={() => toggle(i)} act={act} />
            ))}
          </ul>
          <button className="btn ghost" onClick={() => act("DELETE", undefined, "?type=done")}>
            Clear bought items
          </button>
        </details>
      )}
    </section>
  );
}

function ShopRow({ i, onToggle, act }: { i: ShopItem; onToggle: () => void; act: Act }) {
  return (
    <li className={i.done ? "done" : ""}>
      <label className="what">
        <input type="checkbox" checked={i.done} onChange={onToggle} />
        <span>
          {i.text}
          {i.recipe && <small className="muted"> · {i.recipe}</small>}
        </span>
      </label>
      <button className="x" aria-label={`Remove ${i.text}`} onClick={() => act("DELETE", undefined, `?type=item&id=${i.id}`)}>
        ×
      </button>
    </li>
  );
}

/** The shopping list on Today: what's left to buy, tick off in the shop. Hidden when empty. */
export function ShoppingCard({ onMore, refreshKey }: { onMore: () => void; refreshKey?: number }) {
  const [items, setItems] = useState<ShopItem[] | null>(null);
  useEffect(() => {
    send("GET", "/api/kitchen?only=list")
      .then((j) => setItems(j.shopping))
      .catch(() => setItems([]));
  }, [refreshKey]);
  const open = (items ?? []).filter((i) => !i.done);
  if (!open.length) return null;
  async function tick(i: ShopItem) {
    setItems((l) => (l ?? []).map((x) => (x.id === i.id ? { ...x, done: true } : x)));
    send("PATCH", "/api/kitchen", { type: "item", id: i.id, done: true }).catch(() =>
      setItems((l) => (l ?? []).map((x) => (x.id === i.id ? { ...x, done: false } : x))),
    );
  }
  return (
    <section className="card shop shop-card">
      <h2>Shopping list · {open.length} to buy</h2>
      <ul className="list shop-items">
        {open.slice(0, 8).map((i) => (
          <li key={i.id}>
            <label className="what">
              <input type="checkbox" checked={false} onChange={() => tick(i)} />
              <span>{i.text}</span>
            </label>
          </li>
        ))}
      </ul>
      <button className="link" onClick={onMore}>
        {open.length > 8 ? `All ${open.length} items →` : "Open the list →"}
      </button>
    </section>
  );
}

/* ---------- recipes ---------- */

const stars = (n: number | null) => (n ? "★".repeat(n) + "☆".repeat(5 - n) : "");

function Recipes({ data, act }: { data: Data; act: Act }) {
  const [filter, setFilter] = useState<"try" | "tried" | "all">("try");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const counts = {
    try: data.recipes.filter((r) => r.status === "try").length,
    tried: data.recipes.filter((r) => r.status === "tried").length,
  };
  const shown = data.recipes.filter(
    (r) =>
      (filter === "all" || r.status === filter) &&
      (!q.trim() || `${r.title} ${r.tags ?? ""} ${r.ingredients.join(" ")}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  return (
    <>
      <section className="card">
        <div className="head">
          <h2>Recipes</h2>
          <button className="btn" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            + Add a recipe
          </button>
        </div>
        <div className="chips" role="tablist" aria-label="Which recipes">
          {(
            [
              ["try", `To try · ${counts.try}`],
              ["tried", `Tried · ${counts.tried}`],
              ["all", "All"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={filter === id} className={`chip${filter === id ? " on" : ""}`} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
          <input
            className="rc-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or ingredient"
            aria-label="Search recipes"
          />
        </div>
        {adding && (
          <RecipeForm
            avoid={data.avoid}
            ai={data.ai}
            onCancel={() => setAdding(false)}
            onSave={async (f) => {
              const r = await act("POST", { type: "recipe", ...f });
              if (!r.error) {
                setAdding(false);
                setFilter("try");
              }
              return r.error;
            }}
          />
        )}
        {shown.length === 0 && (
          <p className="muted small">
            {data.recipes.length
              ? "No recipe matches."
              : "Save recipes you want to try: paste a link from any recipe site or the recipe’s text. After you cook one, rate it."}
          </p>
        )}
      </section>
      {shown.map((r) => (
        <RecipeCard
          key={r.id}
          r={r}
          avoid={data.avoid}
          open={openId === r.id}
          onOpen={() => setOpenId(openId === r.id ? null : r.id)}
          act={act}
        />
      ))}
    </>
  );
}

type Draft = { url: string; title: string; servings: string; minutes: string; tags: string; ingredients: string; steps: string; image: string };
const toDraft = (f: Partial<RecipeFields> & { url?: string | null; tags?: string | null }): Draft => ({
  url: f.url ?? "",
  title: f.title ?? "",
  servings: f.servings ? String(f.servings) : "",
  minutes: f.minutes ? String(f.minutes) : "",
  tags: f.tags ?? "",
  ingredients: (f.ingredients ?? []).join("\n"),
  steps: (f.steps ?? []).join("\n"),
  image: f.image ?? "",
});

function RecipeForm({
  recipe,
  avoid,
  ai,
  onSave,
  onCancel,
}: {
  recipe?: Recipe;
  avoid: string;
  ai: boolean;
  onSave: (f: Record<string, unknown>) => Promise<string>;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<"read" | "check">(recipe ? "check" : "read");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [d, setD] = useState<Draft>(toDraft(recipe ?? {}));
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));
  const warn = avoidedIn(d.ingredients.split("\n"), avoid);

  async function read(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() && !text.trim()) {
      setNote("Paste a link or the recipe’s text, or write it yourself.");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const r: { fields: RecipeFields; page: string; pageError: string | null } = await send("POST", "/api/kitchen/read", {
        url: url.trim(),
        text,
      });
      setD(toDraft({ ...r.fields, url: url.trim() }));
      const n = r.fields.ingredients.length;
      setNote(
        r.page === "failed" && !text.trim()
          ? `Couldn’t read the page (${r.pageError}). Copy the recipe’s text and paste it below, or write it in.`
          : n
            ? `Found ${n} ingredients and ${r.fields.steps.length} steps. Check and save.`
            : "No ingredients found. Write them in, one per line.",
      );
      setStep("check");
    } catch (err) {
      setNote((err as Error).message);
    }
    setBusy(false);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err = await onSave({
      title: d.title,
      url: d.url || null,
      image: d.image || null,
      servings: d.servings ? Number(d.servings) : null,
      minutes: d.minutes ? Number(d.minutes) : null,
      tags: d.tags,
      ingredients: d.ingredients.split("\n"),
      steps: d.steps.split("\n"),
    });
    if (err) setNote(err);
  }

  return (
    <div className="tr-set rc-form">
      {step === "read" && (
        <form onSubmit={read} className="rc-read">
          <label>
            Link to the recipe
            <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.kulinarika.net/… or any recipe site" />
          </label>
          <label>
            Or the recipe’s text
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={30000} />
          </label>
          <div className="row-btns">
            <button className="btn" disabled={busy}>
              {busy ? "Reading…" : "Read the recipe"}
            </button>
            <button type="button" className="btn ghost" onClick={() => setStep("check")}>
              Write it myself
            </button>
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
          {ai && <small className="muted">Text without “Ingredients” and “Method” headings is sorted by the built-in AI, which keeps only lines from your text.</small>}
        </form>
      )}
      {note && (
        <p className="small" role="status">
          {note}
        </p>
      )}
      {step === "check" && (
        <form onSubmit={save} className="rc-read">
          <label>
            Name
            <input value={d.title} onChange={set("title")} maxLength={140} required />
          </label>
          <div className="gr-grid">
            <label>
              Servings
              <input inputMode="numeric" value={d.servings} onChange={set("servings")} />
            </label>
            <label>
              Minutes
              <input inputMode="numeric" value={d.minutes} onChange={set("minutes")} />
            </label>
            <label>
              Tags
              <input value={d.tags} onChange={set("tags")} placeholder="quick, cheap, meal prep" maxLength={120} />
            </label>
          </div>
          <label>
            Ingredients <small className="muted">(one per line)</small>
            <textarea value={d.ingredients} onChange={set("ingredients")} rows={6} />
          </label>
          {warn.length > 0 && (
            <p className="rc-warn small" role="status">
              Has {warn.map((w) => w.food).join(", ")}: “{warn[0].line}”.
            </p>
          )}
          <label>
            Method <small className="muted">(one step per line)</small>
            <textarea value={d.steps} onChange={set("steps")} rows={6} />
          </label>
          {!recipe && (
            <label>
              Link (optional)
              <input type="url" inputMode="url" value={d.url} onChange={set("url")} />
            </label>
          )}
          <div className="row-btns">
            <button className="btn">{recipe ? "Save" : "Save recipe"}</button>
            <button type="button" className="btn ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function RecipeCard({ r, avoid, open, onOpen, act }: { r: Recipe; avoid: string; open: boolean; onOpen: () => void; act: Act }) {
  const [serv, setServ] = useState(r.servings ?? 0);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(r.ingredients.map((_, i) => i)));
  const [msg, setMsg] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [rnote, setRnote] = useState(r.note ?? "");
  const [editing, setEditing] = useState(false);
  const factor = r.servings && serv ? serv / r.servings : 1;
  const lines = useMemo(() => r.ingredients.map((l) => scaleLine(l, factor)), [r.ingredients, factor]);
  const warn = avoidedIn(r.ingredients, avoid);
  const meta = [r.minutes ? `${r.minutes} min` : null, r.servings ? `${r.servings} servings` : null, r.tags].filter(Boolean);

  async function toList() {
    const chosen = lines.filter((_, i) => picked.has(i));
    const res = await act("POST", { type: "from-recipe", recipe_id: r.id, lines: chosen });
    setMsg(res.error || (res.added ? `Added ${res.added} to the shopping list.` : "All of it is already on the list."));
  }
  async function cooked() {
    if (!rating) {
      setMsg("Pick 1 to 5 stars.");
      return;
    }
    const res = await act("PATCH", { type: "recipe", id: r.id, status: "tried", rating, note: rnote });
    setMsg(res.error);
    setRating(null);
  }
  async function remove() {
    if (!confirm(`Delete “${r.title}”?`)) return;
    const res = await act("DELETE", undefined, `?type=recipe&id=${r.id}`);
    setMsg(res.error);
  }

  return (
    <section className={`card rc${open ? " open" : ""}`} aria-label={r.title}>
      <button className="rc-sum as-link" onClick={onOpen} aria-expanded={open}>
        {r.image ? (
          // Photos come from the recipe sites themselves.
          // eslint-disable-next-line @next/next/no-img-element
          <img className="rc-img" src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <span className="rc-img rc-img-none" aria-hidden="true">
            🍳
          </span>
        )}
        <span className="rc-t">
          <b>{r.title}</b>
          <small className="muted">
            {meta.join(" · ")}
            {r.from_ai && " · AI idea"}
          </small>
          {r.status === "tried" ? (
            <small className="rc-stars" aria-label={`${r.rating} of 5 stars`}>
              {stars(r.rating)}
              {r.note && <span className="muted"> · {r.note}</span>}
            </small>
          ) : (
            <small className="rc-try">to try</small>
          )}
          {warn.length > 0 && <small className="rc-warn">has {warn.map((w) => w.food).join(", ")}</small>}
        </span>
      </button>
      {open && !editing && (
        <div className="rc-body">
          {r.ingredients.length > 0 && (
            <div>
              <div className="rc-ing-h">
                <h3>Ingredients</h3>
                {r.servings && (
                  <span className="rc-serv" role="group" aria-label="Servings">
                    <button className="chip" onClick={() => setServ((s) => Math.max(1, s - 1))} aria-label="Fewer servings">
                      −
                    </button>
                    <span>{serv} servings</span>
                    <button className="chip" onClick={() => setServ((s) => Math.min(50, s + 1))} aria-label="More servings">
                      +
                    </button>
                  </span>
                )}
              </div>
              <ul className="list rc-ing">
                {lines.map((l, i) => (
                  <li key={i}>
                    <label className="what">
                      <input
                        type="checkbox"
                        checked={picked.has(i)}
                        onChange={() =>
                          setPicked((p) => {
                            const n = new Set(p);
                            if (n.has(i)) n.delete(i);
                            else n.add(i);
                            return n;
                          })
                        }
                      />
                      <span>{l}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <button className="btn add" onClick={toList} disabled={!picked.size}>
                Add {picked.size} to shopping list
              </button>
            </div>
          )}
          {r.steps.length > 0 && (
            <div>
              <h3>Method</h3>
              <ol className="rc-steps">
                {r.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>
          )}
          <div className="rc-made">
            <span className="small">{r.status === "tried" ? "Made it again? Rate it:" : "Made it? Rate it:"}</span>
            <span className="rc-rate" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} stars`}
                  className={(rating ?? 0) >= n ? "on" : ""}
                  onClick={() => setRating(n)}
                >
                  ★
                </button>
              ))}
            </span>
            {rating && (
              <>
                <input value={rnote} onChange={(e) => setRnote(e.target.value)} placeholder="Note, e.g. less salt next time" maxLength={500} aria-label="Note" />
                <button className="btn" onClick={cooked}>
                  Save
                </button>
              </>
            )}
          </div>
          <div className="row-btns">
            {r.url && (
              <a className="btn ghost" href={r.url} target="_blank" rel="noopener noreferrer">
                Open recipe ↗
              </a>
            )}
            {r.status === "tried" && (
              <button className="btn ghost" onClick={() => act("PATCH", { type: "recipe", id: r.id, status: "try" }).then((x) => setMsg(x.error))}>
                Back to “to try”
              </button>
            )}
            <button className="btn ghost" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button className="btn ghost danger" onClick={remove}>
              Delete
            </button>
          </div>
        </div>
      )}
      {open && editing && (
        <RecipeForm
          recipe={r}
          avoid={avoid}
          ai={false}
          onCancel={() => setEditing(false)}
          onSave={async (f) => {
            const res = await act("PATCH", { type: "recipe", id: r.id, ...f });
            if (!res.error) setEditing(false);
            return res.error;
          }}
        />
      )}
      {msg && (
        <p className="small muted" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}

/* ---------- ideas ---------- */

function Ideas({ data, act, onList }: { data: Data; act: Act; onList: () => void }) {
  const [have, setHave] = useState("");
  const [mins, setMins] = useState("");
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [avoid, setAvoid] = useState(data.avoid);
  const [avoidMsg, setAvoidMsg] = useState("");

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const r = await send("POST", "/api/kitchen/read", { have, minutes: mins ? Number(mins) : null });
      setIdeas(r.ideas);
      if (!r.ideas.length) setMsg("No ideas came back. Try again or add more of what you have.");
    } catch (err) {
      setMsg((err as Error).message);
    }
    setBusy(false);
  }
  async function saveAvoid(e: React.FormEvent) {
    e.preventDefault();
    const r = await act("PUT", { avoid });
    setAvoidMsg(r.error || "Saved.");
  }

  return (
    <>
      <section className="card">
        <h2>What can I cook?</h2>
        {!data.ai && <p className="muted small">Ideas need the built-in AI (Groq), which isn’t set up on this site.</p>}
        <form className="tr-set rc-read" onSubmit={ask}>
          <label>
            What you have at home
            <textarea
              value={have}
              onChange={(e) => setHave(e.target.value)}
              rows={2}
              placeholder="eggs, rice, spinach, feta, half an onion"
              maxLength={600}
            />
          </label>
          <div className="chips" role="radiogroup" aria-label="Time">
            {[
              ["", "Any time"],
              ["15", "15 min"],
              ["30", "30 min"],
              ["45", "45 min"],
            ].map(([v, l]) => (
              <button type="button" key={v} role="radio" aria-checked={mins === v} className={`chip${mins === v ? " on" : ""}`} onClick={() => setMins(v)}>
                {l}
              </button>
            ))}
          </div>
          <div className="row-btns">
            <button className="btn" disabled={busy || !data.ai}>
              {busy ? "Thinking…" : "Get 3 ideas"}
            </button>
          </div>
        </form>
        {msg && (
          <p className="small err" role="alert">
            {msg}
          </p>
        )}
        <form className="rc-avoid" onSubmit={saveAvoid}>
          <label>
            Foods I don’t eat <small className="muted">(never suggested, flagged in recipes)</small>
            <input value={avoid} onChange={(e) => setAvoid(e.target.value)} placeholder="e.g. apples, red wine, mushrooms" maxLength={300} />
          </label>
          <button className="btn ghost">Save</button>
          {avoidMsg && (
            <span className="small muted" role="status">
              {avoidMsg}
            </span>
          )}
        </form>
      </section>
      {ideas?.map((i, n) => <IdeaCard key={`${n}-${i.title}`} i={i} act={act} onList={onList} />)}
    </>
  );
}

function IdeaCard({ i, act, onList }: { i: Idea; act: Act; onList: () => void }) {
  const [msg, setMsg] = useState("");
  const [saved, setSaved] = useState(false);
  async function save() {
    const r = await act("POST", {
      type: "recipe",
      title: i.title,
      minutes: i.minutes,
      ingredients: [...i.uses, ...i.missing],
      steps: i.steps,
      tags: "AI idea",
      from_ai: true,
    });
    setMsg(r.error || "Saved to recipes to try.");
    if (!r.error) setSaved(true);
  }
  async function buy() {
    const r = await act("POST", { type: "items", text: i.missing.join(", ") });
    setMsg(r.error || (r.added ? `Added ${r.added} to the shopping list.` : "Already on the list."));
  }
  return (
    <section className="card idea">
      <div className="head">
        <h3>{i.title}</h3>
        {i.minutes && <small className="muted">{i.minutes} min</small>}
      </div>
      {i.why && <p className="small">{i.why}</p>}
      {i.uses.length > 0 && (
        <p className="small">
          <b>Uses:</b> {i.uses.join(", ")}
        </p>
      )}
      {i.missing.length > 0 && (
        <p className="small">
          <b>To buy:</b> {i.missing.join(", ")}
        </p>
      )}
      {i.steps.length > 0 && (
        <ol className="rc-steps small">
          {i.steps.map((s, k) => (
            <li key={k}>{s}</li>
          ))}
        </ol>
      )}
      <div className="row-btns">
        <button className="btn ghost" onClick={save} disabled={saved}>
          Save to try
        </button>
        {i.missing.length > 0 && (
          <button className="btn ghost" onClick={buy}>
            Add “to buy” to the list
          </button>
        )}
        {msg && (
          <span className="small muted" role="status">
            {msg}{" "}
            {msg.includes("shopping list") && (
              <button className="link" onClick={onList}>
                Open list →
              </button>
            )}
          </span>
        )}
      </div>
      <small className="muted">AI suggestion: check amounts and cooking times yourself.</small>
    </section>
  );
}
