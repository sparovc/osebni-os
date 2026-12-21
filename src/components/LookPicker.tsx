"use client";

import { useEffect, useRef, useState } from "react";
import { LOOKS, MODES, applyLook, currentLook, type LookId, type Mode } from "@/lib/looks";
import { useGlide } from "@/lib/useGlide";

type Choice = { look: LookId; mode: Mode };

const lookName = (id: LookId) => LOOKS.find((l) => l.id === id)?.name ?? id;
const modeName = (m: Mode) => MODES.find((x) => x.id === m)?.label.toLowerCase() ?? m;

/** Settings → Look: the site's style and light/dark. Changes at once, with an undo instead of a question. */
export default function LookPicker() {
  const [cur, setCur] = useState<Choice | null>(null);
  const [undo, setUndo] = useState<(Choice & { text: string }) | null>(null);
  // Where the last pointer press was, so the new look spreads out from there.
  const at = useRef<{ x: number; y: number } | null>(null);
  const modeRef = useGlide<HTMLDivElement>(cur?.mode ?? "");

  useEffect(() => setCur(currentLook()), []);

  function choose(next: Choice, el: HTMLElement, text: string) {
    if (!cur || (next.look === cur.look && next.mode === cur.mode)) return;
    const r = el.getBoundingClientRect();
    const from = at.current ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    at.current = null;
    applyLook(next.look, next.mode, from);
    setUndo({ ...cur, text });
    setCur(next);
  }

  const press = (e: React.PointerEvent) => (at.current = { x: e.clientX, y: e.clientY });

  return (
    <section className="card" id="set-look">
      <h2>Look</h2>
      <p className="muted small lk-lead">Colours, type and shapes for the whole site. Saved on this device.</p>
      <div className="lk-list" role="radiogroup" aria-label="Look">
        {LOOKS.map((l) => {
          const on = cur?.look === l.id;
          return (
            <label key={l.id} className={`lk${on ? " on" : ""}`} onPointerDown={press}>
              <input
                type="radio"
                name="look"
                className="sr"
                checked={on}
                onChange={(e) => cur && choose({ look: l.id, mode: cur.mode }, e.currentTarget.parentElement!, `Look changed to ${l.name}.`)}
              />
              <span className="lk-sw" aria-hidden="true">
                {[l.light, l.dark].map((c, i) => (
                  <span key={i} style={{ background: c[0] }}>
                    <i style={{ background: c[1] }} />
                    <b style={{ background: c[2] }} />
                    <b style={{ background: c[3] }} />
                  </span>
                ))}
              </span>
              <span className="lk-t">
                <b>{l.name}</b>
                <small>{l.blurb}</small>
              </span>
              {on && (
                <svg className="lk-check" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M7 12.5l3.2 3.2L17 9" />
                </svg>
              )}
            </label>
          );
        })}
      </div>

      <h3 className="set-h">Light or dark</h3>
      <div ref={modeRef} className="subtabs lk-mode" role="radiogroup" aria-label="Light or dark">
        <i className="glide" aria-hidden="true" />
        {MODES.map((m) => {
          const on = cur?.mode === m.id;
          return (
            <label key={m.id} className={on ? "on" : ""} onPointerDown={press}>
              <input
                type="radio"
                name="mode"
                className="sr"
                checked={on}
                onChange={(e) => cur && choose({ look: cur.look, mode: m.id }, e.currentTarget.parentElement!, `Switched to ${m.label.toLowerCase()}.`)}
              />
              {m.label}
            </label>
          );
        })}
      </div>
      <p className="muted small">Auto follows your device’s setting.</p>

      {undo && (
        <p className="lk-undo" role="status">
          {undo.text}{" "}
          <button
            className="as-link"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              applyLook(undo.look, undo.mode, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
              setCur({ look: undo.look, mode: undo.mode });
              setUndo(null);
            }}
          >
            Undo (back to {lookName(undo.look)}, {modeName(undo.mode)})
          </button>
        </p>
      )}
    </section>
  );
}
