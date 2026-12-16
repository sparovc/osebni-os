"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Obvestila from "@/components/Obvestila";

type Me = { username: string; name: string; place: string };
type Cal = { id: string; name: string; color: string; host: string };

async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) location.href = "/prijava";
  if (!r.ok) throw new Error(j.error || "Napaka.");
  return j as T;
}

export default function Nastavitve() {
  const [me, setMe] = useState<Me | null>(null);
  const [cals, setCals] = useState<Cal[]>([]);
  const [msg, setMsg] = useState<{ k: string; text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState("");
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    setIsNew(new URLSearchParams(location.search).has("nov"));
    api<Me>("/api/me").then(setMe).catch(() => {});
    api<Cal[]>("/api/calendars").then(setCals).catch(() => {});
  }, []);

  const say = (k: string, text: string, err = false) => setMsg({ k, text, err });

  async function run(k: string, fn: () => Promise<void>) {
    setBusy(k);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      say(k, (e as Error).message, true);
    } finally {
      setBusy("");
    }
  }

  const note = (k: string) => (msg?.k === k ? <p className={msg.err ? "err" : "ok"} role="status">{msg.text}</p> : null);

  return (
    <div className="app settings">
      <header className="bar">
        <Link href="/" className="back">← Nazaj</Link>
        <h1>Nastavitve</h1>
      </header>

      {isNew && (
        <section className="card lime">
          <h2>Živjo{me?.name ? `, ${me.name}` : ""}!</h2>
          <p>Za začetek poveži svoje koledarje spodaj in nastavi kraj za vreme. Potem pojdi nazaj na pregled.</p>
        </section>
      )}

      <section className="card">
        <h2>Koledarji</h2>
        {cals.length === 0 && <p className="muted">Še ni povezanih koledarjev.</p>}
        <ul className="list">
          {cals.map((c) => (
            <li key={c.id}>
              <span className="swatch" style={{ background: c.color }} />
              <span className="what">
                {c.name}
                <small>{c.host}</small>
              </span>
              <button
                className="btn ghost"
                disabled={busy === c.id}
                onClick={() =>
                  run(c.id, async () => {
                    await api(`/api/calendars/${c.id}`, "DELETE");
                    setCals((l) => l.filter((x) => x.id !== c.id));
                  })
                }
              >
                Odstrani
              </button>
            </li>
          ))}
        </ul>
        <form
          className="stackform"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = Object.fromEntries(new FormData(form).entries());
            run("cal", async () => {
              const c = await api<Cal & { upcoming: number }>("/api/calendars", "POST", f);
              setCals((l) => [...l, c]);
              form.reset();
              say("cal", `Povezano: ${c.name}. V naslednjih 30 dneh ${c.upcoming} dogodkov.`);
            });
          }}
        >
          <label htmlFor="cal-name">Ime</label>
          <input id="cal-name" name="name" placeholder="npr. Google, Apple, FOV" required maxLength={40} />
          <label htmlFor="cal-url">Povezava (.ics ali webcal://)</label>
          <input id="cal-url" name="url" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" required inputMode="url" autoCapitalize="none" />
          <button className="btn" disabled={busy === "cal"}>{busy === "cal" ? "Preverjam povezavo…" : "Poveži koledar"}</button>
          {note("cal")}
        </form>
        <details className="help">
          <summary>Kje dobim povezavo?</summary>
          <p><b>Google:</b> calendar.google.com → Nastavitve → izberi koledar → Integriraj koledar → <b>Tajni naslov v formatu iCal</b>.</p>
          <p><b>Apple (iCloud):</b> na iPhonu Koledar → Koledarji → (i) ob koledarju → vklopi <b>Javni koledar</b> → Deli povezavo. Povezava se začne z webcal://.</p>
          <p><b>Šola:</b> prilepi povezavo .ics s spletne strani urnika.</p>
          <p className="small muted">Povezava je kot geslo: kdor jo ima, vidi koledar. Tukaj je shranjena samo pod tvojim računom in se drugim ne prikaže. Dogodki se osvežijo vsakih 10 minut.</p>
        </details>
      </section>

      <section className="card">
        <h2>Obvestila na telefon</h2>
        <Obvestila />
      </section>

      <section className="card">
        <h2>Profil</h2>
        {me && (
          <>
            <p className="muted small">Uporabniško ime: {me.username}</p>
            <form
              className="row2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name"));
                run("name", async () => {
                  setMe(await api<Me>("/api/me", "PATCH", { name }));
                  say("name", "Shranjeno.");
                });
              }}
            >
              <label htmlFor="pname">Ime</label>
              <input id="pname" name="name" defaultValue={me.name} maxLength={60} required />
              <button className="btn" disabled={busy === "name"}>Shrani</button>
            </form>
            {note("name")}
            <form
              className="row2"
              onSubmit={(e) => {
                e.preventDefault();
                const place = String(new FormData(e.currentTarget).get("place"));
                run("place", async () => {
                  const m = await api<Me>("/api/me", "PATCH", { place });
                  setMe(m);
                  say("place", `Vreme za: ${m.place}.`);
                });
              }}
            >
              <label htmlFor="place">Kraj za vreme</label>
              <input id="place" name="place" defaultValue={me.place} maxLength={80} required />
              <button className="btn" disabled={busy === "place"}>Shrani</button>
            </form>
            {note("place")}
          </>
        )}
      </section>

      <section className="card">
        <h2>Geslo</h2>
        <form
          className="stackform"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = Object.fromEntries(new FormData(form).entries());
            run("pw", async () => {
              await api("/api/me", "PATCH", f);
              form.reset();
              say("pw", "Geslo je spremenjeno.");
            });
          }}
        >
          <label htmlFor="oldPassword">Trenutno geslo</label>
          <input id="oldPassword" name="oldPassword" type="password" autoComplete="current-password" required />
          <label htmlFor="newPassword">Novo geslo (vsaj 8 znakov)</label>
          <input id="newPassword" name="newPassword" type="password" autoComplete="new-password" minLength={8} required />
          <button className="btn" disabled={busy === "pw"}>Spremeni geslo</button>
          {note("pw")}
        </form>
      </section>

      <section className="card">
        <h2>Račun</h2>
        <button
          className="btn"
          onClick={() =>
            run("out", async () => {
              await api("/api/auth/logout", "POST");
              location.href = "/prijava";
            })
          }
        >
          Odjava
        </button>
        <details className="help danger">
          <summary>Izbriši račun</summary>
          <form
            className="stackform"
            onSubmit={(e) => {
              e.preventDefault();
              const password = String(new FormData(e.currentTarget).get("password"));
              run("del", async () => {
                await api("/api/me", "DELETE", { password });
                location.href = "/prijava";
              });
            }}
          >
            <p className="small">Izbriše račun ter vse koledarje, dogodke, naloge in zapiske. Tega ni mogoče razveljaviti.</p>
            <label htmlFor="delpw">Geslo za potrditev</label>
            <input id="delpw" name="password" type="password" autoComplete="current-password" required />
            <button className="btn danger" disabled={busy === "del"}>Trajno izbriši račun</button>
            {note("del")}
          </form>
        </details>
      </section>
    </div>
  );
}
