"use client";

import { useEffect } from "react";

/**
 * Y2K chrome only: a light follows the pointer along the edge of the card under it. Sets --mx/--my on
 * that card; looks.css draws the glow. Off on touch screens and with reduced motion.
 */
export default function Spotlight() {
  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (document.documentElement.dataset.look !== "chrome") return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const card = (e.target as Element | null)?.closest?.(".card") as HTMLElement | null;
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", move);
    };
  }, []);
  return null;
}
