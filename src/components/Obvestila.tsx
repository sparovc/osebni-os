"use client";

import { useEffect, useState } from "react";

type State = {
  configured: boolean;
  publicKey: string | null;
  devices: number;
  morningPush: boolean;
  briefHour: number;
  remindMinutes: number | null;
};

async function post(data: unknown): Promise<State> {
  const r = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Napaka.");
  return j;
}

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export default function Obvestila() {
  const [st, setSt] = useState<State | null>(null);
  const [here, setHere] = useState<"checking" | "unsupported" | "ios-install" | "blocked" | "off" | "on">("checking");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/push").then((r) => r.json()).then(setSt).catch(() => {});
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setHere(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") return setHere("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setHere(sub ? "on" : "off");
    })().catch(() => setHere("unsupported"));
  }, []);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  const enable = () =>
    act(async () => {
      if (!st?.publicKey) throw new Error("Obvestila na strežniku še niso nastavljena.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setHere(perm === "denied" ? "blocked" : "off");
        throw new Error("Brez dovoljenja za obvestila ne gre.");
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(st.publicKey) });
      setSt(await post({ action: "subscribe", subscription: sub.toJSON() }));
      setHere("on");
      setMsg({ text: "Obvestila so vklopljena na tej napravi." });
    });

  const disable = () =>
    act(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        setSt(await post({ action: "unsubscribe", endpoint: sub.endpoint }));
        await sub.unsubscribe();
      }
      setHere("off");
    });

  const save = (patch: Partial<State>) =>
    act(async () => {
      if (!st) return;
      const next = { ...st, ...patch };
      setSt(await post({ action: "settings", morningPush: next.morningPush, briefHour: next.briefHour, remindMinutes: next.remindMinutes }));
      setMsg({ text: "Shranjeno." });
    });

  if (!st) return <p className="muted">Nalagam…</p>;
  if (!st.configured)
    return <p className="muted">Obvestila na strežniku še niso nastavljena (manjkata ključa VAPID, glej README).</p>;

  return (
    <div className="stackform">
      {here === "ios-install" && (
        <p className="small">Na iPhonu najprej dodaj stran na začetni zaslon (Safari → Deli → Dodaj na začetni zaslon), jo odpri od tam in se vrni sem.</p>
      )}
      {here === "unsupported" && <p className="small muted">Ta brskalnik ne podpira obvestil.</p>}
      {here === "blocked" && <p className="small err">Obvestila so za to stran blokirana. Dovoli jih v nastavitvah brskalnika ali telefona in osveži stran.</p>}
      {(here === "off" || here === "on") && (
        <div className="row-btns">
          {here === "off" ? (
            <button className="btn" onClick={enable} disabled={busy}>Vklopi obvestila na tej napravi</button>
          ) : (
            <>
              <button className="btn" onClick={() => act(async () => { await post({ action: "test" }); setMsg({ text: "Testno obvestilo je poslano." }); })} disabled={busy}>
                Pošlji testno obvestilo
              </button>
              <button className="btn ghost" onClick={disable} disabled={busy}>Izklopi na tej napravi</button>
            </>
          )}
        </div>
      )}
      <p className="small muted">Naprave z vklopljenimi obvestili: {st.devices}. Vklopi jih na vsakem telefonu ali računalniku posebej.</p>

      <label className="check">
        <input type="checkbox" checked={st.morningPush} onChange={(e) => save({ morningPush: e.target.checked })} disabled={busy} />
        Jutranji briefing kot obvestilo
      </label>
      <label htmlFor="brief-hour">Ura briefinga</label>
      <select id="brief-hour" value={st.briefHour} onChange={(e) => save({ briefHour: Number(e.target.value) })} disabled={busy}>
        {[5, 6, 7, 8, 9, 10].map((h) => (
          <option key={h} value={h}>{`${h}:00`}</option>
        ))}
      </select>
      <label htmlFor="remind">Opomnik pred dogodki</label>
      <select
        id="remind"
        value={st.remindMinutes ?? ""}
        onChange={(e) => save({ remindMinutes: e.target.value === "" ? null : Number(e.target.value) })}
        disabled={busy}
      >
        <option value="">Izklopljeno</option>
        {[5, 10, 15, 30, 60].map((m) => (
          <option key={m} value={m}>{`${m} min prej`}</option>
        ))}
      </select>
      <p className="small muted">
        Na brezplačnem Vercelu se samodejno preverja enkrat na dan, zato briefing pride zgodaj zjutraj, med 6. in 9. uro. Za točno uro in opomnike pred dogodki mora biti nastavljen zunanji časovnik (glej README).
      </p>
      {msg && <p className={msg.err ? "err" : "ok"} role="status">{msg.text}</p>}
    </div>
  );
}
