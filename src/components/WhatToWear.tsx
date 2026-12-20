"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BASICS,
  KIND_LABEL,
  KINDS,
  parseWardrobeList,
  type Outfit,
  type WearItem,
  type WearKind,
} from "@/lib/outfit";

type Cond = {
  low: number;
  high: number;
  feels: number;
  rainChance: number | null;
  wind: number | null;
  wet: boolean;
  text: string;
};
type Result = {
  day: string;
  conditions: Cond | null;
  outfit: Outfit | null;
  error?: string;
};
type Wardrobe = { items: WearItem[]; style: string };

async function call<T>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

const WARMTH = ["", "Light", "Medium", "Warm"];

/** Today card: what to wear for the weather, from the user's own wardrobe when they have one. */
export default function WhatToWear() {
  const [forDay, setForDay] = useState<"today" | "tomorrow">("today");
  const [res, setRes] = useState<Record<string, Result | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [wardrobe, setWardrobe] = useState<Wardrobe | null>(null);

  useEffect(() => {
    if (new Date().getHours() >= 18) setForDay("tomorrow");
    call<Wardrobe>("/api/wardrobe")
      .then(setWardrobe)
      .catch(() => {});
  }, []);

  const load = useCallback((f: "today" | "tomorrow", again = false) => {
    setBusy(true);
    call<Result>(`/api/outfit?for=${f}`, again ? "POST" : "GET")
      .then((r) => setRes((m) => ({ ...m, [f]: r })))
      .catch((e) =>
        setRes((m) => ({
          ...m,
          [f]: {
            day: "",
            conditions: null,
            outfit: null,
            error: (e as Error).message,
          },
        })),
      )
      .finally(() => setBusy(false));
  }, []);

  useEffect(() => {
    if (!res[forDay]) load(forDay);
  }, [forDay, res, load]);

  const changed = (w: Wardrobe) => {
    setWardrobe(w);
    setRes({}); // outfits were picked from the old wardrobe
  };

  const r = res[forDay];
  const o = r?.outfit;
  const c = r?.conditions;
  const empty = wardrobe ? wardrobe.items.length === 0 : null;
  return (
    <section className="card wear">
      <div className="head">
        <h2>
          What to wear
          {o?.ai && (
            <span className="ai" title="Picked by AI (Groq) from your wardrobe">
              AI
            </span>
          )}
        </h2>
        <div className="tabs" role="tablist" aria-label="Outfit for">
          {(["today", "tomorrow"] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={forDay === k}
              className={forDay === k ? "on" : ""}
              onClick={() => setForDay(k)}
            >
              {k === "today" ? "Today" : "Tomorrow"}
            </button>
          ))}
        </div>
      </div>
      {!r ? (
        <p className="muted">Checking the weather…</p>
      ) : r.error || !o || !c ? (
        <p className="muted small">
          {r.error || "No forecast for that day yet."}
        </p>
      ) : (
        <>
          <p className="small muted wear-cond">
            Feels like {c.feels}° · {c.low}° to {c.high}°
            {c.rainChance != null ? ` · ${c.rainChance} % rain` : ""}
            {c.wind != null ? ` · wind ${c.wind} km/h` : ""}
          </p>
          <ul className="wear-list">
            {o.pieces.map((p) => (
              <li key={p.kind} className={p.id ? "" : "generic"}>
                <small>{KIND_LABEL[p.kind]}</small>
                <b>{p.name}</b>
              </li>
            ))}
            {o.extras.length > 0 && (
              <li>
                <small>Extras</small>
                <b>{o.extras.join(", ")}</b>
              </li>
            )}
          </ul>
          {o.note && <p className="small">{o.note}</p>}
          {o.tips.map((t) => (
            <p key={t} className="small muted">
              {t}
            </p>
          ))}
          {!o.pieces.some((p) => p.id) && (
            <p className="small muted">
              These are general suggestions. Add your own clothes and they will
              be picked from your wardrobe.
            </p>
          )}
        </>
      )}
      <div className="row-btns">
        <button
          className="btn ghost"
          onClick={() => load(forDay, true)}
          disabled={busy}
        >
          {busy ? "Thinking…" : "Another idea"}
        </button>
        <button
          className="btn ghost"
          onClick={() => setEditing((e) => !e)}
          aria-expanded={editing}
        >
          {editing
            ? "Close wardrobe"
            : empty === true
              ? "Add your clothes"
              : "Wardrobe"}
        </button>
      </div>
      {editing && <WardrobeEditor onChange={changed} initial={wardrobe} />}
    </section>
  );
}

function WardrobeEditor({
  initial,
  onChange,
}: {
  initial: Wardrobe | null;
  onChange: (w: Wardrobe) => void;
}) {
  const [w, setW] = useState<Wardrobe | null>(initial);
  const [style, setStyle] = useState(initial?.style ?? "");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<WearKind>("top");
  const [warmth, setWarmth] = useState<1 | 2 | 3>(2);
  const [rain, setRain] = useState(false);
  const [msg, setMsg] = useState("");
  const [list, setList] = useState("");

  useEffect(() => {
    call<Wardrobe>("/api/wardrobe")
      .then((x) => {
        setW(x);
        setStyle(x.style);
      })
      .catch((e) => setMsg((e as Error).message));
  }, []);

  const apply = async (p: Promise<Wardrobe>, ok = "") => {
    try {
      const x = await p;
      setW(x);
      onChange(x);
      setMsg(ok);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const have = new Set((w?.items ?? []).map((i) => i.name.toLowerCase()));
  const basics = BASICS.filter((b) => !have.has(b.name.toLowerCase()));
  const parsed = list.trim() ? parseWardrobeList(list) : null;
  const fresh = (parsed?.items ?? []).filter(
    (i, n, all) =>
      !have.has(i.name.toLowerCase()) &&
      all.findIndex((j) => j.name.toLowerCase() === i.name.toLowerCase()) === n,
  );
  const addList = async () => {
    // The server takes up to 50 pieces at a time.
    let last: Wardrobe | null = null;
    try {
      for (let i = 0; i < fresh.length; i += 50)
        last = await call<Wardrobe>("/api/wardrobe", "POST", {
          items: fresh.slice(i, i + 50),
        });
    } catch (e) {
      setMsg((e as Error).message);
    }
    if (last) {
      setW(last);
      onChange(last);
      setMsg(`Added ${fresh.length} piece${fresh.length === 1 ? "" : "s"}.`);
      setList(
        parsed!.bad.map((b) => b.text).join("\n"), // keep the lines that need fixing
      );
    }
  };

  return (
    <div className="tr-set wardrobe">
      <label>
        Your style{" "}
        <small className="muted">
          in your words, e.g. Y2K, 90s skate, baggy fits, mostly black
        </small>
        <div className="row-btns">
          <input
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            maxLength={300}
            placeholder="Your style"
          />
          <button
            className="btn ghost"
            onClick={() =>
              apply(
                call<Wardrobe>("/api/wardrobe", "PUT", { style }),
                "Style saved.",
              )
            }
          >
            Save
          </button>
        </div>
      </label>
      {basics.length > 0 && (
        <fieldset>
          <legend>Quick add</legend>
          <div className="chips">
            {basics.map((b) => (
              <button
                key={b.name}
                type="button"
                className="chip"
                onClick={() =>
                  apply(call<Wardrobe>("/api/wardrobe", "POST", b))
                }
              >
                + {b.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset>
        <legend>Add a piece</legend>
        <div className="wear-add">
          <input
            aria-label="Name"
            placeholder="e.g. Black cargo pants"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
          />
          <select
            aria-label="Kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as WearKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <select
            aria-label="Warmth"
            value={warmth}
            onChange={(e) => setWarmth(Number(e.target.value) as 1 | 2 | 3)}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {WARMTH[n]}
              </option>
            ))}
          </select>
          <label className="check">
            <input
              type="checkbox"
              checked={rain}
              onChange={(e) => setRain(e.target.checked)}
            />{" "}
            Waterproof
          </label>
          <button
            className="btn"
            disabled={!name.trim()}
            onClick={() =>
              apply(
                call<Wardrobe>("/api/wardrobe", "POST", {
                  name,
                  kind,
                  warmth,
                  rain,
                }),
              ).then(() => {
                setName("");
                setRain(false);
              })
            }
          >
            Add
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Paste a list</legend>
        <p className="small muted wear-format">
          One piece per line: <code>Name; kind; warmth; waterproof</code>. Only
          the name is needed, the rest is guessed from it.
          <br />
          Kind: jacket, layer, top, bottom, shoes or extra. Warmth: 1 light, 2
          medium, 3 warm. Waterproof: rain (or leave out).
        </p>
        <textarea
          aria-label="Wardrobe list"
          rows={5}
          value={list}
          onChange={(e) => setList(e.target.value)}
          placeholder={
            "Puffer jacket; jacket; 3; rain\nBlack baggy jeans; bottom; 2\nVintage band tee; top; 1\nGore-tex boots; shoes; 3; rain\nBeanie"
          }
        />
        {parsed && (
          <div className="wear-preview small" role="status">
            {fresh.length > 0 && (
              <p>
                {fresh.length} new piece{fresh.length === 1 ? "" : "s"}:{" "}
                {fresh
                  .slice(0, 6)
                  .map(
                    (i) =>
                      `${i.name} (${KIND_LABEL[i.kind].toLowerCase()}, ${WARMTH[i.warmth].toLowerCase()}${i.rain ? ", waterproof" : ""})`,
                  )
                  .join(" · ")}
                {fresh.length > 6 ? ` and ${fresh.length - 6} more` : ""}
              </p>
            )}
            {parsed.items.length > fresh.length && (
              <p className="muted">
                {parsed.items.length - fresh.length} already in your wardrobe or
                listed twice.
              </p>
            )}
            {parsed.bad.length > 0 && (
              <p className="err">
                Not understood (add the kind, e.g. &ldquo;; shoes&rdquo;):{" "}
                {parsed.bad.map((b) => `line ${b.line}: ${b.text}`).join(" · ")}
              </p>
            )}
          </div>
        )}
        <button className="btn" disabled={fresh.length === 0} onClick={addList}>
          Add {fresh.length || ""} piece{fresh.length === 1 ? "" : "s"}
        </button>
      </fieldset>
      {w && w.items.length > 0 && (
        <ul className="list wear-items">
          {w.items.map((i) => (
            <li key={i.id}>
              <span className="what">
                {i.name}
                <small className="muted">
                  {KIND_LABEL[i.kind]} · {WARMTH[i.warmth]}
                  {i.rain ? " · waterproof" : ""}
                </small>
              </span>
              <button
                className="x"
                aria-label={`Remove ${i.name}`}
                onClick={() =>
                  apply(call<Wardrobe>(`/api/wardrobe?id=${i.id}`, "DELETE"))
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
