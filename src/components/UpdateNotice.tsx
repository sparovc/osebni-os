"use client";

import { useEffect, useState } from "react";

/**
 * A page left open (a phone app, a pinned tab) keeps running the build it was opened with. When the
 * server runs a newer one, say so and offer a reload; the user decides when, so nothing typed is lost.
 */
export default function UpdateNotice() {
  const [build, setBuild] = useState<string | null>(null);
  const [later, setLater] = useState<string | null>(null);

  useEffect(() => {
    const mine = process.env.BUILD_ID;
    if (!mine) return;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const { build } = (await r.json()) as { build?: string };
        if (build && build !== mine) setBuild(build);
      } catch {
        // offline: try again next time
      }
    };
    const t = setInterval(check, 15 * 60_000);
    document.addEventListener("visibilitychange", check);
    addEventListener("focus", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      removeEventListener("focus", check);
    };
  }, []);

  if (!build || build === later) return null;
  return (
    <div className="update" role="status">
      <span>A new version of the site is ready.</span>
      <button onClick={() => location.reload()}>Reload</button>
      <button className="x" aria-label="Later" onClick={() => setLater(build)}>
        ×
      </button>
    </div>
  );
}
