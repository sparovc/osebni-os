"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * A sliding indicator for a row of tabs: the container holds `<i className="glide" />` and buttons with
 * aria-selected / aria-pressed / aria-current / aria-checked, or labels around radios. When the choice changes, the indicator's front
 * edge moves first and the back catches up, so it stretches toward the new tab, then settles. Pass the
 * selected id as `key`.
 */
export function useGlide<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  const last = useRef<{ l: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = (animate: boolean) => {
      const bar = box.querySelector<HTMLElement>(":scope > .glide");
      const on = box.querySelector<HTMLElement>(
        ':scope > [aria-selected="true"], :scope > [aria-pressed="true"], :scope > [aria-current="page"], :scope > [aria-checked="true"], :scope > :has(> input:checked)',
      );
      if (!bar) return;
      if (!on) {
        bar.style.opacity = "0";
        last.current = null;
        return;
      }
      const l = on.offsetLeft;
      const w = on.offsetWidth;
      Object.assign(bar.style, { left: `${l}px`, width: `${w}px`, top: `${on.offsetTop}px`, height: `${on.offsetHeight}px`, opacity: "1" });
      box.classList.add("glides");
      const prev = last.current;
      last.current = { l, w };
      if (!animate || !prev || (prev.l === l && prev.w === w) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const right = l > prev.l;
      // Halfway: the leading edge has arrived, the trailing edge is still where it was.
      const mid = right ? { left: `${prev.l}px`, width: `${l + w - prev.l}px` } : { left: `${l}px`, width: `${prev.l + prev.w - l}px` };
      bar.animate(
        [
          { left: `${prev.l}px`, width: `${prev.w}px`, easing: "cubic-bezier(.4,0,.6,1)" },
          { ...mid, offset: 0.45, easing: "cubic-bezier(.2,.7,.2,1)" },
          { left: `${l}px`, width: `${w}px` },
        ],
        { duration: 380 },
      );
    };
    place(true);
    // Fonts loading, a new look or a resize change the tab widths: follow without animating.
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    for (const b of box.children) ro.observe(b);
    return () => ro.disconnect();
  }, [key]);

  return ref;
}
