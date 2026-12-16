"use client";

import { ALL_KINDS, KIND_META, type KindOrOther } from "@/lib/kinds";

/** Type legend; each chip shows or hides that type of event. */
export default function KindLegend({ hidden, onToggle, counts }: { hidden: KindOrOther[]; onToggle: (k: KindOrOther) => void; counts?: Partial<Record<KindOrOther, number>> }) {
  return (
    <div className="kinds" role="group" aria-label="Show or hide event types">
      {ALL_KINDS.map((k) => {
        const off = hidden.includes(k);
        return (
          <button key={k} type="button" className={`kchip ${off ? "off" : ""}`} aria-pressed={!off} title={off ? `Show ${KIND_META[k].label}` : `Hide ${KIND_META[k].label}`} onClick={() => onToggle(k)}>
            <i style={{ background: KIND_META[k].color }} />
            {KIND_META[k].label}
            {counts?.[k] ? <small>{counts[k]}</small> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Inline style for an event block in its type's colour. */
export function kindStyle(e: { kind?: import("@/lib/kinds").Kind }) {
  const m = KIND_META[e.kind ?? "other"];
  return { background: m.color, color: m.ink };
}
