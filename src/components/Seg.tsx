"use client";

import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { useGlide } from "@/lib/useGlide";

/**
 * A segmented switch (Today / Tomorrow, Day / Week / Month …). The marker slides to the picked option, and
 * the part of the card that the switch changes plays a short entrance from the side the marker moved to.
 * Each look draws both in looks.css (.tabs .glide, .swap-in). `value` is the picked option's id.
 */
export default function Seg({
  value,
  className,
  children,
  ...rest
}: { value: string; className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const ref = useGlide<HTMLDivElement>(value);
  const last = useRef<{ value: string; x: number } | null>(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const on = box.querySelector<HTMLElement>(":scope > .on");
    const x = on?.offsetLeft ?? 0;
    const prev = last.current;
    last.current = { value, x };
    if (!prev || prev.value === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // What the switch changes: the rest of its card after the block that holds the switch.
    const card = box.closest<HTMLElement>(".card");
    if (!card) return;
    let top: Element | null = box;
    while (top && top.parentElement !== card) top = top.parentElement;
    if (!top) return;
    const dir = x >= prev.x ? "r" : "l";
    const targets: HTMLElement[] = [];
    for (let el = top.nextElementSibling; el; el = el.nextElementSibling) {
      if (el instanceof HTMLElement && !el.classList.contains("sr")) targets.push(el);
    }
    for (const el of targets) {
      el.classList.remove("swap-in", "swap-l", "swap-r");
      void el.offsetWidth; // restart the animation
      el.classList.add("swap-in", `swap-${dir}`);
      el.addEventListener("animationend", () => el.classList.remove("swap-in", "swap-l", "swap-r"), { once: true });
    }
  }, [value, ref]);

  return (
    <div ref={ref} className={`tabs ${className ?? ""}`.trim()} {...rest}>
      <i className="glide" aria-hidden="true" />
      {children}
    </div>
  );
}
