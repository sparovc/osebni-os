"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BASICS,
  COLOR_HEX,
  colorOf,
  COLORS,
  guessKind,
  KIND_LABEL,
  KINDS,
  parseWardrobeList,
  patternOf,
  type Color,
  type WearItem,
  type WearKind,
} from "@/lib/outfit";
import { PRIORITY_LABEL, shopOf, wishTotals, type Wish } from "@/lib/wishlist";

export type Wardrobe = { items: WearItem[]; style: string };

async function call<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (r.status === 401) location.href = "/login";
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

const WARMTH = ["", "Light", "Medium", "Warm"];
const eur = (v: number) => `€${v.toFixed(2)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "3 jackets", "1 pair of shoes": how many of a kind the wardrobe has. */
const OWN: Record<WearKind, [string, string]> = {
  outer: ["jacket", "jackets"],
  layer: ["mid layer", "mid layers"],
  top: ["top", "tops"],
  bottom: ["pair of bottoms", "pairs of bottoms"],
  shoes: ["pair of shoes", "pairs of shoes"],
  extra: ["extra", "extras"],
};
const ownedText = (k: WearKind, n: number) => plural(n, OWN[k][0], OWN[k][1]);

/** Shrinks a photo in the browser to at most 900 px and a JPEG under 580 kB (the server takes up to 600 kB). */
async function shrink(file: File, max = 900): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("This photo can't be read here. Try a JPEG or PNG.");
    }
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("This browser can't make the photo smaller.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.55]) {
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", q));
      if (b && b.size <= 580_000) return b;
    }
    throw new Error("That photo is too big.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sends a photo for a piece or a wish; returns the new photo's id. */
async function uploadPhoto(owner: "piece" | "wish", id: string, file: File) {
  const blob = await shrink(file);
  const r = await fetch(`/api/wardrobe/photo?for=${owner}&id=${id}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "The photo didn't upload.");
  return j.photo as string;
}

export const photoUrl = (id: string) => `/api/wardrobe/photo/${id}`;

/** The picture of a piece or wish, or a swatch of its colour with its kind when there is no photo. */
function Pic({ photo, color, label, alt }: { photo?: string | null; color?: Color | null; label: string; alt: string }) {
  return (
    <div className="wr-pic">
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl(photo)} alt={alt} loading="lazy" />
      ) : (
        <span className="wr-ph" style={color ? { background: COLOR_HEX[color] } : undefined}>
          <span>{label}</span>
        </span>
      )}
    </div>
  );
}

/** "Photo" button: picks a photo (camera or library on a phone) and hands it on. */
function PhotoPick({ label, onFile, disabled }: { label: string; onFile: (f: File) => void; disabled?: boolean }) {
  return (
    <label className={`chip wr-file${disabled ? " off" : ""}`}>
      {label}
      <input
        type="file"
        accept="image/*"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
    </label>
  );
}

export default function WardrobeTab({ part }: { part: "clothes" | "wishlist" }) {
  const [w, setW] = useState<Wardrobe | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    call<Wardrobe>("/api/wardrobe")
      .then(setW)
      .catch((e) => setErr((e as Error).message));
  }, []);
  if (err) return <p className="err">{err}</p>;
  if (!w) return <p className="muted">Loading…</p>;
  return part === "wishlist" ? (
    <Wishlist wardrobe={w} onWardrobe={setW} />
  ) : (
    <Clothes w={w} onChange={setW} />
  );
}

/* ---------- Clothes ---------- */

function Clothes({ w, onChange }: { w: Wardrobe; onChange: (w: Wardrobe) => void }) {
  const [kind, setKind] = useState<WearKind | "all">("all");
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const apply = async (p: Promise<Wardrobe>, ok = "") => {
    try {
      const x = await p;
      onChange(x);
      setMsg(ok);
      return x;
    } catch (e) {
      setMsg((e as Error).message);
      return null;
    }
  };
  const setPhoto = async (id: string, file: File | null) => {
    setBusy(id);
    setMsg("");
    try {
      if (file) await uploadPhoto("piece", id, file);
      else await call(`/api/wardrobe/photo?for=piece&id=${id}`, "DELETE");
      onChange(await call<Wardrobe>("/api/wardrobe"));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of w.items) m.set(i.kind, (m.get(i.kind) ?? 0) + 1);
    return m;
  }, [w.items]);
  const shown = w.items.filter((i) => kind === "all" || i.kind === kind);
  const away = w.items.filter((i) => i.away).length;
  const withPhoto = w.items.filter((i) => i.photo).length;

  const list = (
    <section className="card wardrobe">
      <div className="head">
        <h2>Clothes</h2>
        <span className="muted small">
          {plural(w.items.length, "piece")}
          {w.items.length > 0 && ` · ${withPhoto} with a photo`}
          {away > 0 && ` · ${away} in the wash`}
        </span>
      </div>
      {w.items.length === 0 ? (
        <p className="muted">
          Nothing here yet. Add your clothes below: the outfit on the Today tab is then picked from them.
        </p>
      ) : (
        <>
          <div className="chips" role="group" aria-label="Kind">
            {[{ id: "all" as const, name: "All", n: w.items.length }, ...KINDS.map((k) => ({ id: k, name: KIND_LABEL[k], n: counts.get(k) ?? 0 }))]
              .filter((x) => x.n > 0 || x.id === kind)
              .map((x) => (
                <button
                  key={x.id}
                  className={`chip ${kind === x.id ? "on" : ""}`}
                  aria-pressed={kind === x.id}
                  onClick={() => setKind(x.id)}
                >
                  {x.name} <small>{x.n}</small>
                </button>
              ))}
          </div>
          <ul className="wr-grid">
            {shown.map((i) =>
              edit === i.id ? (
                <li key={i.id} className="wr-card editing">
                  <PieceForm
                    item={i}
                    busy={busy === i.id}
                    onPhoto={(f) => setPhoto(i.id, f)}
                    onCancel={() => setEdit(null)}
                    onSave={(f) =>
                      apply(call<Wardrobe>("/api/wardrobe", "PATCH", { id: i.id, ...f }), "Saved.").then((x) => x && setEdit(null))
                    }
                  />
                </li>
              ) : (
                <li key={i.id} className={`wr-card${i.away ? " away" : ""}`}>
                  <Pic photo={i.photo} color={colorOf(i)} label={KIND_LABEL[i.kind]} alt={i.name} />
                  <div className="wr-info">
                    <b>
                      {i.name}
                      {i.fav ? " ★" : ""}
                    </b>
                    <small className="muted">
                      {KIND_LABEL[i.kind]} · {WARMTH[i.warmth]}
                      {colorOf(i) ? ` · ${colorOf(i)}` : ""}
                      {patternOf(i) ? " · pattern" : ""}
                      {i.rain ? " · waterproof" : ""}
                      {i.away ? " · in the wash" : ""}
                    </small>
                  </div>
                  <div className="wr-acts">
                    <button
                      className={`chip${i.fav ? " on" : ""}`}
                      aria-pressed={!!i.fav}
                      aria-label={`Favourite: ${i.name}`}
                      onClick={() => apply(call<Wardrobe>("/api/wardrobe", "PATCH", { id: i.id, fav: !i.fav }))}
                    >
                      ★
                    </button>
                    <button
                      className={`chip${i.away ? " on" : ""}`}
                      aria-pressed={!!i.away}
                      title="In the wash: not picked until it's back"
                      onClick={() => apply(call<Wardrobe>("/api/wardrobe", "PATCH", { id: i.id, away: !i.away }))}
                    >
                      Wash
                    </button>
                    <PhotoPick
                      label={busy === i.id ? "Uploading…" : i.photo ? "New photo" : "Photo"}
                      disabled={busy === i.id}
                      onFile={(f) => setPhoto(i.id, f)}
                    />
                    <button className="chip" onClick={() => setEdit(i.id)} aria-label={`Edit ${i.name}`}>
                      Edit
                    </button>
                    <button
                      className="x"
                      aria-label={`Remove ${i.name}`}
                      onClick={() => {
                        if (confirm(`Remove ${i.name} from your wardrobe?`))
                          apply(call<Wardrobe>(`/api/wardrobe?id=${i.id}`, "DELETE"));
                      }}
                    >
                      ×
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        </>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </section>
  );
  const add = <AddClothes w={w} onChange={onChange} />;
  return (
    <div className="single">
      {w.items.length === 0 ? add : list}
      {w.items.length === 0 ? list : add}
    </div>
  );
}

/** Adding clothes: one piece (with a photo), quick basics, a pasted list, and the user's style. */
function AddClothes({ w, onChange }: { w: Wardrobe; onChange: (w: Wardrobe) => void }) {
  const [style, setStyle] = useState(w.style);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<WearKind | "">("");
  const [warmth, setWarmth] = useState<1 | 2 | 3>(2);
  const [rain, setRain] = useState(false);
  const [color, setColor] = useState<Color | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [list, setList] = useState("");

  const apply = async (p: Promise<Wardrobe>, ok = "") => {
    try {
      const x = await p;
      onChange(x);
      setMsg(ok);
      return x;
    } catch (e) {
      setMsg((e as Error).message);
      return null;
    }
  };
  const guessed = name.trim() ? guessKind(name) : null;
  const have = new Set(w.items.map((i) => i.name.toLowerCase()));
  const basics = BASICS.filter((b) => !have.has(b.name.toLowerCase()));
  const parsed = list.trim() ? parseWardrobeList(list) : null;
  const fresh = (parsed?.items ?? []).filter(
    (i, n, all) => !have.has(i.name.toLowerCase()) && all.findIndex((j) => j.name.toLowerCase() === i.name.toLowerCase()) === n,
  );

  async function addOne(e: React.FormEvent) {
    e.preventDefault();
    const k = kind || guessed;
    if (!k) {
      setMsg("Pick what kind of piece it is.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const x = await call<Wardrobe & { added: string[] }>("/api/wardrobe", "POST", {
        name,
        kind: k,
        warmth,
        rain,
        color: color || null,
      });
      let done: Wardrobe = x;
      if (file && x.added[0]) {
        try {
          await uploadPhoto("piece", x.added[0], file);
          done = await call<Wardrobe>("/api/wardrobe");
        } catch (e) {
          setMsg(`Added, but the photo didn't upload: ${(e as Error).message}`);
        }
      }
      onChange(done);
      setName("");
      setKind("");
      setRain(false);
      setColor("");
      setFile(null);
      setMsg((m) => m || `Added ${name.trim()}.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function addList() {
    // The server takes up to 50 pieces at a time.
    let last: Wardrobe | null = null;
    try {
      for (let i = 0; i < fresh.length; i += 50)
        last = await call<Wardrobe>("/api/wardrobe", "POST", { items: fresh.slice(i, i + 50) });
    } catch (e) {
      setMsg((e as Error).message);
    }
    if (last) {
      onChange(last);
      setMsg(`Added ${plural(fresh.length, "piece")}.`);
      setList(parsed!.bad.map((b) => b.text).join("\n")); // keep the lines that need fixing
    }
  }

  return (
    <section className="card wardrobe tr-set wr-addcard">
      <h2>Add clothes</h2>
      <form className="wear-add" onSubmit={addOne}>
        <input
          aria-label="Name"
          placeholder="e.g. Black baggy cargo pants"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          required
        />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as WearKind | "")}>
          <option value="">{guessed ? `Kind: ${KIND_LABEL[guessed]} (from name)` : "Kind…"}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <select aria-label="Warmth" value={warmth} onChange={(e) => setWarmth(Number(e.target.value) as 1 | 2 | 3)}>
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {WARMTH[n]}
            </option>
          ))}
        </select>
        <select aria-label="Colour" value={color} onChange={(e) => setColor(e.target.value as Color | "")}>
          <option value="">Colour: from name</option>
          {COLORS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={rain} onChange={(e) => setRain(e.target.checked)} /> Waterproof
        </label>
        <span className="wr-filerow">
          <PhotoPick label={file ? "Change photo" : "Add a photo"} onFile={setFile} disabled={busy} />
          {file && (
            <>
              <span className="small muted wr-fname">{file.name}</span>
              <button type="button" className="x" aria-label="Leave the photo out" onClick={() => setFile(null)}>
                ×
              </button>
            </>
          )}
        </span>
        <button className="btn" disabled={!name.trim() || busy}>
          {busy ? "Adding…" : "Add"}
        </button>
      </form>
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
      {basics.length > 0 && (
        <details open={w.items.length === 0}>
          <summary>Quick add basics</summary>
          <div className="chips">
            {basics.map((b) => (
              <button key={b.name} type="button" className="chip" onClick={() => apply(call<Wardrobe>("/api/wardrobe", "POST", b))}>
                + {b.name}
              </button>
            ))}
          </div>
        </details>
      )}
      <details>
        <summary>Paste a list</summary>
        <p className="small muted wear-format">
          One piece per line: <code>Name; kind; warmth; waterproof; colour</code>. Only the name is needed, the rest is guessed
          from it.
          <br />
          Kind: jacket, layer, top, bottom, shoes or extra. Warmth: 1 light, 2 medium, 3 warm. Waterproof: rain (or leave out).
          Colour: black, white, grey, navy, denim, beige, olive… (or in the name, e.g. &ldquo;Black hoodie&rdquo;).
        </p>
        <textarea
          aria-label="Wardrobe list"
          rows={5}
          value={list}
          onChange={(e) => setList(e.target.value)}
          placeholder={"Puffer jacket; jacket; 3; rain\nBlack baggy jeans; bottom; 2\nVintage band tee; top; 1\nGore-tex boots; shoes; 3; rain\nBeanie"}
        />
        {parsed && (
          <div className="wear-preview small" role="status">
            {fresh.length > 0 && (
              <p>
                {plural(fresh.length, "new piece")}:{" "}
                {fresh
                  .slice(0, 6)
                  .map((i) => `${i.name} (${KIND_LABEL[i.kind].toLowerCase()}, ${WARMTH[i.warmth].toLowerCase()}${i.rain ? ", waterproof" : ""})`)
                  .join(" · ")}
                {fresh.length > 6 ? ` and ${fresh.length - 6} more` : ""}
              </p>
            )}
            {parsed.items.length > fresh.length && (
              <p className="muted">{parsed.items.length - fresh.length} already in your wardrobe or listed twice.</p>
            )}
            {parsed.bad.length > 0 && (
              <p className="err">
                Not understood (add the kind, e.g. &ldquo;; shoes&rdquo;): {parsed.bad.map((b) => `line ${b.line}: ${b.text}`).join(" · ")}
              </p>
            )}
          </div>
        )}
        <button className="btn" disabled={fresh.length === 0} onClick={addList}>
          Add {fresh.length || ""} piece{fresh.length === 1 ? "" : "s"}
        </button>
      </details>
      <label>
        Your style <small className="muted">in your words, e.g. Y2K, 90s skate, baggy fits, mostly black</small>
        <span className="row-btns">
          <input value={style} onChange={(e) => setStyle(e.target.value)} maxLength={300} placeholder="Your style" />
          <button className="btn ghost" onClick={() => apply(call<Wardrobe>("/api/wardrobe", "PUT", { style }), "Style saved.")}>
            Save
          </button>
        </span>
      </label>
    </section>
  );
}

/** Edit one piece: name, kind, warmth, colour, pattern, waterproof, and its photo. */
function PieceForm({
  item,
  busy,
  onSave,
  onCancel,
  onPhoto,
}: {
  item: WearItem;
  busy: boolean;
  onSave: (f: Record<string, unknown>) => void;
  onCancel: () => void;
  onPhoto: (f: File | null) => void;
}) {
  const [f, setF] = useState({
    name: item.name,
    kind: item.kind,
    warmth: item.warmth,
    rain: item.rain,
    color: item.color ?? "",
    pattern: item.pattern == null ? "" : item.pattern ? "yes" : "no",
  });
  return (
    <form
      className="wear-add wear-edit"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          name: f.name,
          kind: f.kind,
          warmth: f.warmth,
          rain: f.rain,
          color: f.color || null,
          pattern: f.pattern === "" ? null : f.pattern === "yes",
        });
      }}
    >
      <input aria-label="Name" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} required />
      <select aria-label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as WearKind })}>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>
      <select aria-label="Warmth" value={f.warmth} onChange={(e) => setF({ ...f, warmth: Number(e.target.value) as 1 | 2 | 3 })}>
        {[1, 2, 3].map((n) => (
          <option key={n} value={n}>
            {WARMTH[n]}
          </option>
        ))}
      </select>
      <select aria-label="Colour" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value as Color | "" })}>
        <option value="">Colour: from name</option>
        {COLORS.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <select aria-label="Pattern" value={f.pattern} onChange={(e) => setF({ ...f, pattern: e.target.value })}>
        <option value="">Pattern: from name</option>
        <option value="no">Plain</option>
        <option value="yes">Patterned</option>
      </select>
      <label className="check">
        <input type="checkbox" checked={f.rain} onChange={(e) => setF({ ...f, rain: e.target.checked })} /> Waterproof
      </label>
      <span className="wr-filerow">
        <PhotoPick label={busy ? "Uploading…" : item.photo ? "New photo" : "Add a photo"} disabled={busy} onFile={onPhoto} />
        {item.photo && (
          <button type="button" className="chip" disabled={busy} onClick={() => onPhoto(null)}>
            Remove photo
          </button>
        )}
      </span>
      <span className="row-btns">
        <button className="btn">Save</button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </form>
  );
}

/* ---------- Wishlist ---------- */

type WL = { wishlist: Wish[] };
type WishForm = { name: string; link: string; price: string; size: string; kind: WearKind | ""; priority: 1 | 2 | 3; note: string };
const EMPTY: WishForm = { name: "", link: "", price: "", size: "", kind: "", priority: 2, note: "" };

function WishFields({ f, set }: { f: WishForm; set: (f: WishForm) => void }) {
  const guessed = f.name.trim() ? guessKind(f.name) : null;
  return (
    <>
      <input
        aria-label="What"
        placeholder="e.g. Carhartt double knee pants"
        value={f.name}
        maxLength={80}
        onChange={(e) => set({ ...f, name: e.target.value })}
        required
      />
      <input
        aria-label="Shop link"
        className="wr-wide"
        type="url"
        inputMode="url"
        placeholder="Shop link (https://…)"
        value={f.link}
        maxLength={500}
        onChange={(e) => set({ ...f, link: e.target.value })}
      />
      <input
        aria-label="Price, €"
        placeholder="Price, €"
        inputMode="decimal"
        value={f.price}
        maxLength={10}
        onChange={(e) => set({ ...f, price: e.target.value })}
      />
      <input aria-label="Size" placeholder="Size, e.g. M or 30/32" value={f.size} maxLength={20} onChange={(e) => set({ ...f, size: e.target.value })} />
      <select aria-label="Kind" value={f.kind} onChange={(e) => set({ ...f, kind: e.target.value as WearKind | "" })}>
        <option value="">{guessed ? `Kind: ${KIND_LABEL[guessed]} (from name)` : "Kind: not set"}</option>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>
      <select aria-label="Priority" value={f.priority} onChange={(e) => set({ ...f, priority: Number(e.target.value) as 1 | 2 | 3 })}>
        <option value={1}>Need</option>
        <option value={2}>Want</option>
        <option value={3}>Maybe</option>
      </select>
      <input
        aria-label="Note"
        className="wr-wide"
        placeholder="Note, e.g. wait for sale, try on first"
        value={f.note}
        maxLength={300}
        onChange={(e) => set({ ...f, note: e.target.value })}
      />
    </>
  );
}

const formBody = (f: WishForm) => ({
  name: f.name,
  link: f.link.trim() || null,
  price: f.price.trim() || null,
  size: f.size,
  kind: f.kind || (f.name.trim() ? guessKind(f.name) : null) || null,
  priority: f.priority,
  note: f.note,
});

function Wishlist({ wardrobe, onWardrobe }: { wardrobe: Wardrobe; onWardrobe: (w: Wardrobe) => void }) {
  const [list, setList] = useState<Wish[] | null>(null);
  const [f, setF] = useState<WishForm>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [pri, setPri] = useState<0 | 1 | 2 | 3>(0);
  const [edit, setEdit] = useState<string | null>(null);
  const [buy, setBuy] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    call<{ wishlist: Wish[] }>("/api/wardrobe/wishlist")
      .then((j) => setList(j.wishlist))
      .catch((e) => setMsg((e as Error).message));
  }, []);

  const run = async <T extends { wishlist: Wish[] }>(p: Promise<T>, ok = "") => {
    try {
      const j = await p;
      setList(j.wishlist);
      setMsg(ok);
      return j;
    } catch (e) {
      setMsg((e as Error).message);
      return null;
    }
  };
  const reload = async () => setList((await call<{ wishlist: Wish[] }>("/api/wardrobe/wishlist")).wishlist);
  const setPhoto = async (id: string, file: File | null) => {
    setBusy(id);
    setMsg("");
    try {
      if (file) await uploadPhoto("wish", id, file);
      else await call(`/api/wardrobe/photo?for=wish&id=${id}`, "DELETE");
      await reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy("add");
    const j = await run(call<{ wishlist: Wish[]; added: string }>("/api/wardrobe/wishlist", "POST", formBody(f)));
    if (j) {
      if (file) {
        try {
          await uploadPhoto("wish", j.added, file);
          await reload();
        } catch (err) {
          setMsg(`Added, but the photo didn't upload: ${(err as Error).message}`);
        }
      }
      setMsg((m) => m || `Added ${f.name.trim()}.`);
      setF(EMPTY);
      setFile(null);
    }
    setBusy(null);
  }

  const owned = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of wardrobe.items) m.set(i.kind, (m.get(i.kind) ?? 0) + 1);
    return m;
  }, [wardrobe.items]);
  if (!list) return <p className="muted">{msg || "Loading…"}</p>;
  const year = new Date().getFullYear();
  const t = wishTotals(list, year);
  const open = list.filter((x) => !x.boughtAt);
  const shown = open.filter((x) => !pri || x.priority === pri);
  const bought = list.filter((x) => x.boughtAt);

  return (
    <div className="single">
      <section className="card wardrobe wishlist">
        <div className="head">
          <h2>Wishlist</h2>
          <span className="muted small">
            {plural(t.open, "thing")} to buy
            {t.openSum > 0 && ` · ${eur(t.openSum)}`}
            {t.unpriced > 0 && ` (${t.unpriced} without a price)`}
          </span>
        </div>
        {(t.need > 0 || t.boughtCount > 0) && (
          <dl className="wr-sums">
            {t.need > 0 && (
              <div>
                <dt>Need</dt>
                <dd>{eur(t.need)}</dd>
              </div>
            )}
            {t.openSum - t.need > 0.005 && (
              <div>
                <dt>Want and maybe</dt>
                <dd>{eur(Math.round((t.openSum - t.need) * 100) / 100)}</dd>
              </div>
            )}
            {t.boughtCount > 0 && (
              <div>
                <dt>Bought in {year}</dt>
                <dd>
                  {eur(t.boughtSum)} <small>{plural(t.boughtCount, "thing")}</small>
                </dd>
              </div>
            )}
          </dl>
        )}
        {open.length > 0 && (
          <div className="chips" role="group" aria-label="Priority">
            {([0, 1, 2, 3] as const).map((p) => {
              const n = p ? open.filter((x) => x.priority === p).length : open.length;
              if (p && !n && pri !== p) return null;
              return (
                <button key={p} className={`chip ${pri === p ? "on" : ""}`} aria-pressed={pri === p} onClick={() => setPri(p)}>
                  {p ? PRIORITY_LABEL[p] : "All"} <small>{n}</small>
                </button>
              );
            })}
          </div>
        )}
        {open.length === 0 && <p className="muted">Nothing on the list. Add what you&apos;d like to buy below, with the shop link and price.</p>}
        <ul className="wr-grid">
          {shown.map((x) =>
            edit === x.id ? (
              <li key={x.id} className="wr-card editing">
                <EditWish
                  wish={x}
                  busy={busy === x.id}
                  onPhoto={(file) => setPhoto(x.id, file)}
                  onCancel={() => setEdit(null)}
                  onSave={(b) => run(call<WL>("/api/wardrobe/wishlist", "PATCH", { id: x.id, ...b }), "Saved.").then((j) => j && setEdit(null))}
                />
              </li>
            ) : (
              <li key={x.id} className={`wr-card p${x.priority}`}>
                <Pic photo={x.photo} label={x.kind ? KIND_LABEL[x.kind] : "Wish"} alt={x.name} />
                <div className="wr-info">
                  <b>{x.name}</b>
                  <span className="wr-price">
                    {x.price != null ? eur(x.price) : <span className="muted">no price</span>}
                    {x.price != null && x.firstPrice != null && x.firstPrice !== x.price && (
                      <small className={x.price < x.firstPrice ? "down" : "up"}>
                        {x.price < x.firstPrice ? "↓" : "↑"} from {eur(x.firstPrice)}
                      </small>
                    )}
                  </span>
                  <small className="muted">
                    <span className={`wr-pri p${x.priority}`}>{PRIORITY_LABEL[x.priority]}</span>
                    {x.size ? ` · size ${x.size}` : ""}
                    {x.kind ? ` · you own ${ownedText(x.kind, owned.get(x.kind) ?? 0)}` : ""}
                  </small>
                  {x.link && (
                    <a className="wr-shop" href={x.link} target="_blank" rel="noopener noreferrer nofollow">
                      {shopOf(x.link)} ↗
                    </a>
                  )}
                  {x.note && <small className="wr-note">{x.note}</small>}
                </div>
                {buy === x.id ? (
                  <BuyForm
                    wish={x}
                    onCancel={() => setBuy(null)}
                    onBuy={async (b) => {
                      const j = await run(
                        call<{ wishlist: Wish[]; piece: string | null }>("/api/wardrobe/wishlist", "PATCH", { id: x.id, bought: true, ...b }),
                      );
                      if (j) {
                        setBuy(null);
                        if (j.piece) {
                          onWardrobe(await call<Wardrobe>("/api/wardrobe"));
                          setMsg(`Bought: ${x.name} is in your wardrobe now.`);
                        } else setMsg(`Bought: ${x.name}.`);
                      }
                    }}
                  />
                ) : (
                  <div className="wr-acts">
                    <button className="chip" onClick={() => setBuy(x.id)}>
                      Bought
                    </button>
                    <PhotoPick
                      label={busy === x.id ? "Uploading…" : x.photo ? "New photo" : "Photo"}
                      disabled={busy === x.id}
                      onFile={(file) => setPhoto(x.id, file)}
                    />
                    <button className="chip" onClick={() => setEdit(x.id)} aria-label={`Edit ${x.name}`}>
                      Edit
                    </button>
                    <button
                      className="x"
                      aria-label={`Remove ${x.name}`}
                      onClick={() => {
                        if (confirm(`Remove ${x.name} from the wishlist?`)) run(call<WL>(`/api/wardrobe/wishlist?id=${x.id}`, "DELETE"));
                      }}
                    >
                      ×
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
        {msg && (
          <p className="small" role="status">
            {msg}
          </p>
        )}
        {bought.length > 0 && (
          <details className="wr-bought">
            <summary>Bought ({bought.length})</summary>
            <ul className="list">
              {bought.map((x) => (
                <li key={x.id}>
                  <span>
                    {x.name}{" "}
                    <small className="muted">
                      {x.boughtAt}
                      {x.boughtPrice != null ? ` · ${eur(x.boughtPrice)}` : ""}
                      {x.link ? ` · ${shopOf(x.link)}` : ""}
                    </small>
                  </span>
                  <span className="wr-acts">
                    <button className="chip" onClick={() => run(call<WL>("/api/wardrobe/wishlist", "PATCH", { id: x.id, bought: false }))}>
                      Not bought
                    </button>
                    <button className="x" aria-label={`Remove ${x.name}`} onClick={() => run(call<WL>(`/api/wardrobe/wishlist?id=${x.id}`, "DELETE"))}>
                      ×
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section className="card wardrobe tr-set wr-addcard">
        <h2>Add to the wishlist</h2>
        <form className="wear-add wr-wishform" onSubmit={add}>
          <WishFields f={f} set={setF} />
          <span className="wr-filerow">
            <PhotoPick label={file ? "Change photo" : "Add a photo"} onFile={setFile} disabled={busy === "add"} />
            {file && (
              <>
                <span className="small muted wr-fname">{file.name}</span>
                <button type="button" className="x" aria-label="Leave the photo out" onClick={() => setFile(null)}>
                  ×
                </button>
              </>
            )}
          </span>
          <button className="btn" disabled={!f.name.trim() || busy === "add"}>
            {busy === "add" ? "Adding…" : "Add"}
          </button>
        </form>
        <p className="small muted">
          Tip: a screenshot from the shop works as the photo. Prices aren&apos;t read from the shop (most shops block servers), so
          change the price here when it drops: the card shows how much it went down.
        </p>
      </section>
    </div>
  );
}

function EditWish({
  wish,
  busy,
  onSave,
  onCancel,
  onPhoto,
}: {
  wish: Wish;
  busy: boolean;
  onSave: (b: Record<string, unknown>) => void;
  onCancel: () => void;
  onPhoto: (f: File | null) => void;
}) {
  const [f, setF] = useState<WishForm>({
    name: wish.name,
    link: wish.link ?? "",
    price: wish.price == null ? "" : String(wish.price),
    size: wish.size ?? "",
    kind: wish.kind ?? "",
    priority: wish.priority,
    note: wish.note,
  });
  return (
    <form
      className="wear-add wr-wishform"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(formBody(f));
      }}
    >
      <WishFields f={f} set={setF} />
      <span className="wr-filerow">
        <PhotoPick label={busy ? "Uploading…" : wish.photo ? "New photo" : "Add a photo"} disabled={busy} onFile={onPhoto} />
        {wish.photo && (
          <button type="button" className="chip" disabled={busy} onClick={() => onPhoto(null)}>
            Remove photo
          </button>
        )}
      </span>
      <span className="row-btns">
        <button className="btn">Save</button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </form>
  );
}

/** "Bought": what was paid, and whether it goes into the wardrobe (with its photo). */
function BuyForm({
  wish,
  onBuy,
  onCancel,
}: {
  wish: Wish;
  onBuy: (b: { boughtPrice: string | null; toWardrobe?: { kind: WearKind } }) => void;
  onCancel: () => void;
}) {
  const [paid, setPaid] = useState(wish.price == null ? "" : String(wish.price));
  const [toW, setToW] = useState(true);
  const [kind, setKind] = useState<WearKind | "">(wish.kind ?? guessKind(wish.name) ?? "");
  return (
    <form
      className="wr-buy"
      onSubmit={(e) => {
        e.preventDefault();
        onBuy({ boughtPrice: paid.trim() || null, toWardrobe: toW && kind ? { kind } : undefined });
      }}
    >
      <label>
        Paid, €
        <input inputMode="decimal" value={paid} maxLength={10} onChange={(e) => setPaid(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={toW} onChange={(e) => setToW(e.target.checked)} /> Add to my wardrobe
      </label>
      {toW && (
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as WearKind | "")} required>
          <option value="">Kind…</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      )}
      <span className="row-btns">
        <button className="btn">Done</button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </form>
  );
}
