"use client";

import { useCallback, useEffect, useState } from "react";
import {
  COLOR_HEX,
  KIND_LABEL,
  type Color,
  type Outfit,
  type WearItem,
} from "@/lib/outfit";
import { photoUrl } from "./Wardrobe";
import Seg from "./Seg";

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

/** A small swatch of a piece's colour. */
function Dot({ color }: { color?: Color | null }) {
  if (!color) return null;
  return <span className="wear-dot" style={{ background: COLOR_HEX[color] }} title={color} aria-hidden />;
}

/** Today card: what to wear for the weather, from the user's own wardrobe when they have one. */
export default function WhatToWear({ onWardrobe }: { onWardrobe?: () => void }) {
  const [forDay, setForDay] = useState<"today" | "tomorrow">("today");
  const [res, setRes] = useState<Record<string, Result | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [wardrobe, setWardrobe] = useState<Wardrobe | null>(null);

  useEffect(() => {
    if (new Date().getHours() >= 18) setForDay("tomorrow");
    call<Wardrobe>("/api/wardrobe")
      .then(setWardrobe)
      .catch(() => {});
  }, []);

  const load = useCallback((f: "today" | "tomorrow", again = false, swap?: string) => {
    setBusy(true);
    call<Result>(`/api/outfit?for=${f}`, again || swap ? "POST" : "GET", swap ? { swap } : undefined)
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

  const r = res[forDay];
  const o = r?.outfit;
  const c = r?.conditions;
  const empty = wardrobe ? wardrobe.items.length === 0 : null;
  const photoOf = new Map((wardrobe?.items ?? []).map((i) => [i.id, i.photo]));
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
        <Seg value={forDay} role="tablist" aria-label="Outfit for">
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
        </Seg>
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
              <li
                key={p.kind}
                className={`${p.id ? "" : "generic"}${p.id && photoOf.get(p.id) ? " has-pic" : ""}`}
              >
                {p.id && photoOf.get(p.id) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="wear-thumb" src={photoUrl(photoOf.get(p.id)!)} alt="" loading="lazy" />
                )}
                <small>{KIND_LABEL[p.kind]}</small>
                <b>
                  <Dot color={p.color} />
                  {p.name}
                </b>
                {p.id && (
                  <button
                    className="wear-swap"
                    onClick={() => load(forDay, false, p.id!)}
                    disabled={busy}
                    aria-label={`Not ${p.name} today: pick something else`}
                    title="Not this one today"
                  >
                    ↻
                  </button>
                )}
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
        {onWardrobe && (
          <button className="btn ghost" onClick={onWardrobe}>
            {empty === true ? "Add your clothes →" : "Wardrobe →"}
          </button>
        )}
      </div>
    </section>
  );
}
