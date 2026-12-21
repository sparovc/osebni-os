"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useGlide } from "@/lib/useGlide";

export type Tab = { id: string; label: string; count?: number };

/**
 * The section tabs. As many as fit stay in the row, in their order; the rest go into a "More" menu, so the
 * row never scrolls sideways. The open tab is always in the row, taking the place of the last one that fits.
 * Which tabs fit is worked out from the real widths (they change with the look's font and the window).
 */
export function TabBar({
  tabs,
  value,
  stuck,
  onPick,
}: {
  tabs: Tab[];
  value: string;
  stuck: boolean;
  onPick: (id: string) => void;
}) {
  const ref = useGlide<HTMLElement>(value);
  const [over, setOver] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  // Hidden tabs are marked on the elements (data-over), not through React, so measuring never paints.
  const fit = useRef(() => {});
  fit.current = () => {
    const nav = ref.current;
    if (!nav) return;
    const btns = [...nav.querySelectorAll<HTMLElement>(":scope > [data-tab]")];
    const more = nav.querySelector<HTMLElement>(":scope > .more");
    if (!more) return;
    btns.forEach((b) => b.removeAttribute("data-over"));
    more.removeAttribute("data-over");
    const cs = getComputedStyle(nav);
    const gap = parseFloat(cs.columnGap) || 0;
    const room = nav.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1;
    const w = btns.map((b) => b.getBoundingClientRect().width);
    const total = w.reduce((a, b) => a + b, 0) + gap * (btns.length - 1);
    let keep = btns.map(() => true);
    if (total > room) {
      const left = room - more.getBoundingClientRect().width - gap;
      const on = btns.findIndex((b) => b.dataset.tab === valueRef.current);
      let used = on >= 0 ? w[on] + gap : 0;
      keep = btns.map((_, i) => {
        if (i === on) return true;
        if (used + w[i] + gap > left) return false;
        used += w[i] + gap;
        return true;
      });
      // Past the first gap, nothing further fits: keep the row in order (no tab after a hidden one).
      const firstOut = keep.findIndex((k, i) => !k && i !== on);
      if (firstOut >= 0) keep = keep.map((k, i) => (i === on ? true : i < firstOut ? k : false));
    }
    const out: string[] = [];
    btns.forEach((b, i) => {
      if (!keep[i]) {
        b.setAttribute("data-over", "");
        out.push(b.dataset.tab!);
      }
    });
    if (!out.length) more.setAttribute("data-over", "");
    setOver((prev) => (prev.join() === out.join() ? prev : out));
  };

  const sig = tabs.map((t) => `${t.id}:${t.count ?? 0}`).join();
  useLayoutEffect(() => {
    fit.current();
  }, [value, sig]);

  useEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    const ro = new ResizeObserver(() => fit.current());
    ro.observe(nav);
    // A new look loads its fonts: tab widths change once they arrive.
    const mo = new MutationObserver(() => fit.current());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-look"] });
    document.fonts?.ready.then(() => fit.current());
    const onFont = () => fit.current();
    document.fonts?.addEventListener?.("loadingdone", onFont);
    return () => {
      ro.disconnect();
      mo.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", onFont);
    };
  }, [ref]);

  // The menu opens under More, its right edge on the button's (kept inside the bar), and grows from the button.
  useLayoutEffect(() => {
    const nav = ref.current;
    const menu = menuRef.current;
    const more = moreRef.current;
    if (!open || !nav || !menu || !more) return;
    const right = more.offsetLeft + more.offsetWidth;
    const left = Math.max(0, Math.min(right - menu.offsetWidth, nav.clientWidth - menu.offsetWidth));
    menu.style.left = `${left}px`;
    menu.style.setProperty("--ox", `${more.offsetLeft + more.offsetWidth / 2 - left}px`);
  }, [open, ref]);

  // The menu closes on a pick, a click outside it, or Escape (focus goes back to More).
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("button")?.focus();
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !moreRef.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        moreRef.current?.focus();
      }
    };
    addEventListener("pointerdown", down);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("pointerdown", down);
      removeEventListener("keydown", key);
    };
  }, [open]);
  useEffect(() => {
    if (!over.length) setOpen(false);
  }, [over.length]);

  const hidden = tabs.filter((t) => over.includes(t.id));
  const hiddenCount = hidden.reduce((a, t) => a + (t.count ?? 0), 0);

  function menuKeys(e: React.KeyboardEvent) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  return (
    <nav ref={ref} className={`views${stuck ? " stuck" : ""}`} aria-label="Sections">
      <i className="glide" aria-hidden="true" />
      {tabs.map((t, i) => (
        <button
          key={t.id}
          data-tab={t.id}
          aria-current={value === t.id ? "page" : undefined}
          className={value === t.id ? "on" : ""}
          onClick={() => onPick(t.id)}
          title={i < 9 ? `Key ${i + 1}` : undefined}
        >
          <span className="tl">{t.label}</span>
          {!!t.count && (
            <span className="count" key={`${t.id}${t.count}`}>
              {t.count}
            </span>
          )}
        </button>
      ))}
      <button
        ref={moreRef}
        className={`more${open ? " open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="tl">More</span>
        {hiddenCount > 0 && <span className="count" key={`m${hiddenCount}`}>{hiddenCount}</span>}
        <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && hidden.length > 0 && (
        <div ref={menuRef} className="more-menu" role="menu" aria-label="More sections" onKeyDown={menuKeys}>
          {hidden.map((t) => (
            <button
              key={t.id}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onPick(t.id);
              }}
            >
              {t.label}
              {!!t.count && <span className="count">{t.count}</span>}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}
