"use client";

import { useEffect } from "react";

const PRESSABLE = "button, .btn, .chip, [role='menuitem'], label.btn";

/**
 * Pointer effects for the looks; looks.css decides what each look draws with them.
 * - Hover (mouse only): --mx/--my on the card under the pointer (Y2K chrome's edge light) and --bx/--by on the
 *   button under it (chrome's glare).
 * - Press (mouse and touch): a ripple from where it was pressed (Classic, chrome). Other looks hide it.
 * Nothing runs with reduced motion.
 */
export default function PointerFx() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fine = matchMedia("(pointer: fine)").matches;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const t = e.target as Element | null;
        const card = t?.closest?.(".card") as HTMLElement | null;
        if (card) {
          const r = card.getBoundingClientRect();
          card.style.setProperty("--mx", `${e.clientX - r.left}px`);
          card.style.setProperty("--my", `${e.clientY - r.top}px`);
        }
        const btn = t?.closest?.(PRESSABLE) as HTMLElement | null;
        if (btn) {
          const r = btn.getBoundingClientRect();
          btn.style.setProperty("--bx", `${e.clientX - r.left}px`);
          btn.style.setProperty("--by", `${e.clientY - r.top}px`);
        }
      });
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const look = document.documentElement.dataset.look;
      if (look !== "classic" && look !== "chrome") return;
      const host = (e.target as Element | null)?.closest?.(PRESSABLE) as HTMLElement | null;
      if (!host || host.closest(".leaflet-container") || (host as HTMLButtonElement).disabled) return;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      const r = host.getBoundingClientRect();
      const rip = document.createElement("span");
      rip.className = "rip";
      rip.setAttribute("aria-hidden", "true");
      const i = document.createElement("i");
      const size = Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY)) * 2;
      Object.assign(i.style, { left: `${e.clientX - r.left}px`, top: `${e.clientY - r.top}px`, width: `${size}px`, height: `${size}px` });
      rip.appendChild(i);
      host.appendChild(rip);
      setTimeout(() => rip.remove(), 650);
    };
    if (fine) document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", down, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", down);
    };
  }, []);
  return null;
}
