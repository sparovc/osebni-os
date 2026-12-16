"use client";

import { useState } from "react";

export default function Login() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr("");
    const f = new FormData(e.currentTarget);
    const data = Object.fromEntries(f.entries());
    if (mode === "register" && data.password !== data.password2) {
      setErr("Passwords don't match.");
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
      if (!r.ok) throw new Error(j.error || "Something went wrong.");
      location.href = mode === "register" ? "/settings?new=1" : "/";
    } catch (ex) {
      setErr((ex as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form onSubmit={submit} className="card" key={mode}>
        <h1>Personal OS</h1>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}>
            New account
          </button>
        </div>
        {mode === "register" && (
          <>
            <label htmlFor="name">Name</label>
            <input id="name" name="name" autoComplete="given-name" maxLength={60} />
          </>
        )}
        <label htmlFor="username">Username</label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" required minLength={3} maxLength={30} pattern="[a-zA-Z0-9._\-]+" />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 8 : 1} />
        {mode === "register" && (
          <>
            <label htmlFor="password2">Repeat password</label>
            <input id="password2" name="password2" type="password" autoComplete="new-password" required minLength={8} />
            <label htmlFor="code">Sign-up code (if the site asks for one)</label>
            <input id="code" name="code" autoComplete="off" />
          </>
        )}
        {err && <p className="err" role="alert">{err}</p>}
        <button type="submit" disabled={busy}>{busy ? "…" : mode === "login" ? "Sign in" : "Create account"}</button>
        <p className="small muted">Your calendars, events, tasks and notes belong to your account and only you can see them, on every device.</p>
      </form>
    </main>
  );
}
