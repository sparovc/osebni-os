"use client";

import { useEffect, useRef } from "react";
import SettingsPanel from "./SettingsPanel";

/**
 * Settings in a panel that slides over the page from the right. Esc, the Close
 * buttons (top and bottom, for thumbs on a phone) or a tap outside close it.
 */
export default function SettingsDrawer({
  at,
  onClose,
}: {
  at: string;
  onClose: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  // The page re-renders every second (clock): keep the latest onClose without re-running the effect.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    addEventListener("keydown", onKey);
    document.body.classList.add("drawer-open");
    box.current?.focus();
    return () => {
      removeEventListener("keydown", onKey);
      document.body.classList.remove("drawer-open");
      back?.focus?.();
    };
  }, []);

  return (
    <div
      className="drawer-wrap"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-h"
        tabIndex={-1}
        ref={box}
      >
        <header className="drawer-head">
          <h2 id="drawer-h">Settings</h2>
          <button className="drawer-x" aria-label="Close settings" onClick={onClose}>
            <span aria-hidden="true">✕</span> Close
          </button>
        </header>
        <div className="drawer-body">
          <SettingsPanel at={at} />
        </div>
        <footer className="drawer-foot">
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </footer>
      </aside>
    </div>
  );
}
