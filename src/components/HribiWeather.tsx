"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fold } from "@/lib/hills";
import { cssColor } from "@/lib/looks";

const slug = (name: string) => fold(name).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "vrh";
/** hribi.net finds the summit by its number; the area's number in the address may be any. */
export const hribiPage = (id: number, name: string, what: "gora" | "vreme_gora") => `https://www.hribi.net/${what}/${slug(name)}/1/${id}`;

const W = 320;
/**
 * hribi.net's forecast for other sites: five days in pictures. Their script writes into the page it's on, so it
 * runs in a frame of its own that can't reach this one. The number and the name are the only things it gets.
 */
export default function HribiWeather({ id, name }: { id: number; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<{ ok: boolean; h: number } | null>(null);
  const doc = useMemo(() => {
    const ink = cssColor("--ink", "#121211");
    const scheme = getComputedStyle(document.documentElement).colorScheme || "light dark";
    const safe = name.replace(/[&<>"]/g, " ");
    return `<!doctype html><html><head><meta charset="utf-8"><style>
html{color-scheme:${scheme}}body{margin:0;overflow:hidden;background:transparent;font-family:system-ui,sans-serif}
font{font-size:14px!important;font-weight:600;color:${ink}!important}img{display:block}a{text-decoration:none}
</style></head><body><span id="vreme_hribi_net_${id}"><a href="${hribiPage(id, safe, "vreme_gora")}">${safe}</a></span>
<script src="https://www.hribi.net/vreme_hribi_net/000000/${W}/${id}/5/3"></script>
<script>(function(){function tell(){parent.postMessage({hribi:${id},ok:document.images.length>0,h:document.body.scrollHeight},"*")}
tell();addEventListener("load",tell)})()</script></body></html>`;
  }, [id, name]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || (e.data as { hribi?: unknown })?.hribi !== id) return;
      const h = Number((e.data as { h?: unknown }).h);
      setState({ ok: (e.data as { ok?: unknown }).ok === true, h: Number.isFinite(h) ? Math.min(200, Math.max(40, Math.ceil(h))) : 90 });
    };
    window.addEventListener("message", on);
    // A blocked or slow script says nothing: then only the links are left.
    const t = setTimeout(() => setState((s) => s ?? { ok: false, h: 0 }), 10_000);
    return () => {
      window.removeEventListener("message", on);
      clearTimeout(t);
    };
  }, [id]);
  return (
    <div className="hl-hribi">
      {state?.ok === false ? (
        <p className="small muted">Their forecast didn&apos;t load here.</p>
      ) : (
        <iframe
          ref={frame}
          title={`Forecast for ${name} from hribi.net`}
          srcDoc={doc}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          width={W}
          height={state?.h ?? 90}
        />
      )}
      <p className="small">
        <a href={hribiPage(id, name, "vreme_gora")} target="_blank" rel="noreferrer">
          Hour by hour ↗
        </a>{" "}
        <a href={hribiPage(id, name, "gora")} target="_blank" rel="noreferrer">
          Routes on hribi.net ↗
        </a>
      </p>
    </div>
  );
}
