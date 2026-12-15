"use client";

import { useState } from "react";

export default function Prijava() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const f = new FormData(e.currentTarget);
    const data = Object.fromEntries(f.entries());
    if (mode === "register" && data.password !== data.password2) {
      setErr("Gesli se ne ujemata.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Napaka.");
      location.href = mode === "register" ? "/nastavitve?nov=1" : "/";
    } catch (ex) {
      setErr((ex as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form onSubmit={submit} className="card" key={mode}>
        <h1>Osebni OS</h1>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>
            Prijava
          </button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}>
            Nov račun
          </button>
        </div>
        {mode === "register" && (
          <>
            <label htmlFor="name">Ime</label>
            <input id="name" name="name" autoComplete="given-name" maxLength={60} />
          </>
        )}
        <label htmlFor="username">Uporabniško ime</label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" required minLength={3} maxLength={30} pattern="[a-zA-Z0-9._\-]+" />
        <label htmlFor="password">Geslo</label>
        <input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 8 : 1} />
        {mode === "register" && (
          <>
            <label htmlFor="password2">Ponovi geslo</label>
            <input id="password2" name="password2" type="password" autoComplete="new-password" required minLength={8} />
            <label htmlFor="code">Koda za registracijo (če jo stran zahteva)</label>
            <input id="code" name="code" autoComplete="off" />
          </>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <button type="submit" disabled={busy}>{busy ? "…" : mode === "login" ? "Vstopi" : "Ustvari račun"}</button>
        <p className="small muted">Tvoji koledarji, dogodki, naloge in zapiski so vezani na tvoj račun in vidni samo tebi, na vseh napravah.</p>
      </form>
    </main>
  );
}
