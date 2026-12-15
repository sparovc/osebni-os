export default async function Login({ searchParams }: { searchParams: Promise<{ napaka?: string }> }) {
  const { napaka } = await searchParams;
  return (
    <main className="login">
      <form method="post" action="/api/login" className="card">
        <h1>Osebni OS</h1>
        <label htmlFor="password">Geslo</label>
        <input id="password" name="password" type="password" autoComplete="current-password" autoFocus required />
        {napaka && <p className="err">Napačno geslo.</p>}
        <button type="submit">Vstopi</button>
      </form>
    </main>
  );
}
