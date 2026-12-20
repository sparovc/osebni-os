"use client";

import { useEffect, useState } from "react";
import { PERIODS, ago, eur, priceState, type Album, type DiscogsItem, type Period, type Track, type Vinyl } from "@/lib/music";
import type { Listening, MusicPrefs } from "@/lib/musicDb";

type VinylOut = Vinyl & { currency: string | null };
type Data = {
  prefs: MusicPrefs;
  configured: { discogsSearch: boolean; ai: boolean };
  albums: Album[];
  vinyl: VinylOut[];
};
type Act = (method: string, body?: unknown, query?: string) => Promise<string>;
type Pick = { artist: string; title: string; year: number | null; why: string; cover: string | null; url: string | null; checked: boolean };

async function send(method: string, url: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work. Try again.");
  return j;
}

const money = (v: number, cur: string | null) => (cur && cur !== "EUR" ? `${v.toFixed(2)} ${cur}` : eur(v));

/** A cover, or the album's initials on a tile when there's none. */
function Cover({ src, name, size = 56 }: { src: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken)
    // Covers come from Last.fm's and Discogs' image servers, so a plain img is enough.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="mu-cover" src={src} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span className="mu-cover mu-blank" style={{ width: size, height: size }} aria-hidden>
      {letters || "♪"}
    </span>
  );
}

function Stars({ value, onChange, label }: { value: number | null; onChange?: (v: number | null) => void; label: string }) {
  return (
    <span className="mu-stars" role={onChange ? "group" : undefined} aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) =>
        onChange ? (
          <button
            key={n}
            type="button"
            className={value != null && n <= value ? "on" : ""}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            aria-pressed={value === n}
            onClick={() => onChange(value === n ? null : n)}
          >
            ★
          </button>
        ) : (
          <span key={n} className={value != null && n <= value ? "on" : ""} aria-hidden>
            ★
          </span>
        ),
      )}
    </span>
  );
}

/**
 * Music: what you play (Last.fm), albums to listen to (with AI picks), and a vinyl wishlist with the
 * cheapest copy on Discogs.
 */
export default function Music({ part, onPart }: { part: string; onPart: (p: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<{ artist: string; title: string } | null>(null);
  useEffect(() => {
    send("GET", "/api/music")
      .then(setData)
      .catch((e) => setErr(e.message));
  }, []);
  const act: Act = async (method, body, query = "") => {
    try {
      setData(await send(method, `/api/music${query}`, body));
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  };
  if (!data)
    return (
      <div className="single music">
        <section className="card">
          <h2>Music</h2>
          <p className={err ? "err" : "muted"}>{err || "Loading…"}</p>
        </section>
      </div>
    );
  return (
    <div className="single music">
      {part === "albums" ? (
        <Albums data={data} act={act} />
      ) : part === "vinyl" ? (
        <Wishlist data={data} act={act} draft={draft} onDraftUsed={() => setDraft(null)} />
      ) : (
        <Listen
          data={data}
          act={act}
          onWish={(d) => {
            setDraft(d);
            onPart("vinyl");
          }}
          onQueue={async (d) => act("POST", { type: "album", ...d })}
        />
      )}
    </div>
  );
}

/* ---------- listening (ListenBrainz) ---------- */

function ListenSetup({ data, act }: { data: Data; act: Act }) {
  const [name, setName] = useState(data.prefs.listenbrainz ?? "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="card mu-setup">
      <h2>Connect ListenBrainz</h2>
      <p>ListenBrainz keeps a list of everything you play, like Last.fm, but it is free and open, so this site can read it without a paid key.</p>
      <ol className="mu-steps">
        <li>
          Make a free account at{" "}
          <a href="https://listenbrainz.org" target="_blank" rel="noreferrer">
            listenbrainz.org
          </a>{" "}
          (a MusicBrainz account).
        </li>
        <li>
          Connect Spotify in{" "}
          <a href="https://listenbrainz.org/settings/music-services/details/" target="_blank" rel="noreferrer">
            Settings → Music services
          </a>
          . Spotify makes you reconnect every 6 months.
        </li>
        <li>Enter your ListenBrainz username here.</li>
      </ol>
      <p className="muted small">Plays show up within minutes; top artists and albums are worked out once a day, so a new account needs a day.</p>
      <form
        className="mu-inline"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg(await act("PUT", { listenbrainz: name }));
          setBusy(false);
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ListenBrainz username" aria-label="ListenBrainz username" maxLength={64} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <button className="btn" disabled={busy || !name.trim()}>
          {busy ? "Checking…" : "Save"}
        </button>
      </form>
      {msg && <p className="err">{msg}</p>}
    </section>
  );
}

function TrackLine({ t, big }: { t: Track; big?: boolean }) {
  return (
    <li className={`mu-track${big ? " big" : ""}`}>
      <Cover src={t.cover} name={t.album || t.name} size={big ? 96 : 44} />
      <span className="st-t">
        {big && <small className={t.nowPlaying ? "mu-live" : "muted"}>{t.nowPlaying ? "▶ Playing now" : `Last played · ${ago(t.at)}`}</small>}
        <b>{t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.name}</a> : t.name}</b>
        <small className="muted">
          {t.artist}
          {t.album ? ` · ${t.album}` : ""}
          {!big && !t.nowPlaying ? ` · ${ago(t.at)}` : ""}
          {!big && t.nowPlaying ? " · now" : ""}
        </small>
      </span>
    </li>
  );
}

function Listen({
  data,
  act,
  onWish,
  onQueue,
}: {
  data: Data;
  act: Act;
  onWish: (d: { artist: string; title: string }) => void;
  onQueue: (d: { artist: string; title: string }) => Promise<string>;
}) {
  const [period, setPeriod] = useState<Period>("this_week");
  const [l, setL] = useState<Listening | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [changing, setChanging] = useState(false);
  const user = data.prefs.listenbrainz;
  useEffect(() => {
    if (!user) return;
    let live = true;
    setErr("");
    send("GET", `/api/music?listen=${period}`)
      .then((j) => live && setL(j))
      .catch((e) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [user, period]);
  if (!user || changing)
    return (
      <>
        <ListenSetup data={data} act={async (m, b) => {
          const e = await act(m, b);
          if (!e) setChanging(false);
          return e;
        }} />
        {user && (
          <button className="link" onClick={() => setChanging(false)}>
            Keep {user}
          </button>
        )}
      </>
    );
  const top = l?.artists[0]?.plays || 1;
  const inQueue = (a: { artist: string; name: string }) =>
    data.albums.some((x) => x.artist.toLowerCase() === a.artist.toLowerCase() && x.title.toLowerCase() === a.name.toLowerCase());
  return (
    <>
      <section className="card mu-now">
        {err ? <p className="err">{err}</p> : !l ? <p className="muted">Loading your listening…</p> : null}
        {l && (
          <>
            <ul className="list mu-list">{l.recent[0] ? <TrackLine t={l.recent[0]} big /> : <li className="muted">No plays yet.</li>}</ul>
            <div className="mu-counts">
              <span>
                <b>{l.today}</b> plays today
              </span>
              <span>
                <b>
                  {l.week}
                  {l.weekCapped ? "+" : ""}
                </b>{" "}
                in the last 7 days
              </span>
            </div>
          </>
        )}
      </section>

      <section className="card">
        <div className="st-head">
          <h2>Top</h2>
          <div className="chips mu-periods" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button key={p.id} className={`chip${period === p.id ? " on" : ""}`} aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {l && l.period === period && (
          <>
            <h3 className="mu-h3">Artists</h3>
            {l.artists.length ? (
              <ol className="mu-rank">
                {l.artists.map((a, i) => (
                  <li key={a.name}>
                    <span className="mu-n">{i + 1}</span>
                    <span className="mu-name">{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.name}</a> : a.name}</span>
                    <span className="mu-bar" aria-hidden>
                      <i style={{ width: `${Math.max(4, (a.plays / top) * 100)}%` }} />
                    </span>
                    <span className="mu-plays">{a.plays}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">No statistics for this period yet. ListenBrainz works them out once a day.</p>
            )}

            {l.albums.length > 0 && (
              <>
                <h3 className="mu-h3">Albums</h3>
                <ul className="mu-grid">
                  {l.albums.map((a) => (
                    <li key={`${a.artist}|${a.name}`} className="mu-tile">
                      <Cover src={a.cover} name={a.name} size={120} />
                      <b>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.name}</a> : a.name}</b>
                      <small className="muted">
                        {a.artist} · {a.plays} plays
                      </small>
                      <span className="mu-tile-btns">
                        <button className="chip" onClick={() => onWish({ artist: a.artist, title: a.name })} title="Add to the vinyl wishlist">
                          + Vinyl
                        </button>
                        {!inQueue(a) && (
                          <button className="chip" onClick={async () => setMsg(await onQueue({ artist: a.artist, title: a.name }))} title="Add to albums to listen to">
                            + List
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {msg && <p className="err">{msg}</p>}

            {l.tracks.length > 0 && (
              <>
                <h3 className="mu-h3">Songs</h3>
                <ol className="mu-rank">
                  {l.tracks.map((t, i) => (
                    <li key={`${t.artist}|${t.name}`}>
                      <span className="mu-n">{i + 1}</span>
                      <span className="mu-name">
                        {t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.name}</a> : t.name} <small className="muted">· {t.artist}</small>
                      </span>
                      <span className="mu-plays">{t.plays}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </>
        )}
      </section>

      {l && l.recent.length > 1 && (
        <section className="card">
          <h2>Recently played</h2>
          <ul className="list mu-list">
            {l.recent.slice(1).map((t, i) => (
              <TrackLine key={`${t.at}|${i}`} t={t} />
            ))}
          </ul>
        </section>
      )}

      <section className="card mu-foot">
        <span>
          ListenBrainz: <b>{user}</b>{" "}
          <button className="link" onClick={() => setChanging(true)}>
            Change
          </button>
        </span>
        <label className="st-check">
          <input type="checkbox" checked={data.prefs.card} onChange={async (e) => setMsg(await act("PUT", { card: e.target.checked }))} /> Show on Today
        </label>
      </section>
    </>
  );
}

/* ---------- albums to listen to ---------- */

function Albums({ data, act }: { data: Data; act: Act }) {
  const [text, setText] = useState("");
  const [linkTo, setLinkTo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickErr, setPickErr] = useState("");
  // Oldest first, like a queue: the top one is also "Next to listen to" on Today.
  const queue = data.albums.filter((a) => a.status === "queue").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const heard = data.albums.filter((a) => a.status === "heard").sort((a, b) => (b.heard_at ?? "").localeCompare(a.heard_at ?? ""));
  return (
    <>
      <section className="card">
        <div className="st-head">
          <h2>To listen to · {queue.length}</h2>
          {data.configured.ai && (
            <button
              className="btn"
              disabled={picking}
              onClick={async () => {
                setPicking(true);
                setPickErr("");
                try {
                  setPicks((await send("POST", "/api/music", { type: "picks" })).picks);
                } catch (e) {
                  setPickErr((e as Error).message);
                }
                setPicking(false);
              }}
            >
              {picking ? "Thinking…" : "✦ Pick 3 for me"}
            </button>
          )}
        </div>
        <form
          className="mu-inline"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await act("POST", { type: "album", text, link: linkTo });
            setMsg(r);
            if (!r) {
              setText("");
              setLinkTo("");
            }
            setBusy(false);
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Artist - Album" aria-label="Artist - Album" maxLength={300} required />
          <input value={linkTo} onChange={(e) => setLinkTo(e.target.value)} placeholder="Link (optional)" aria-label="Link" type="url" maxLength={1000} />
          <button className="btn" disabled={busy}>
            Add
          </button>
        </form>
        {msg && <p className="err">{msg}</p>}
        {pickErr && <p className="err">{pickErr}</p>}
        {picks && (
          <div className="mu-picks">
            <h3 className="mu-h3">Picked for you</h3>
            {picks.length ? (
              <ul className="list mu-list">
                {picks.map((p) => (
                  <li key={`${p.artist}|${p.title}`} className="mu-album">
                    <Cover src={p.cover} name={p.title} />
                    <span className="st-t">
                      <b>{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a> : p.title}</b>
                      <small className="muted">
                        {p.artist}
                        {p.year ? ` · ${p.year}` : ""}
                        {!p.checked ? " · not checked on MusicBrainz" : ""}
                      </small>
                      {p.why && <small>{p.why}</small>}
                    </span>
                    <span className="row-btns">
                      <button
                        className="btn"
                        onClick={async () => {
                          const r = await act("POST", { type: "album", artist: p.artist, title: p.title, cover: p.cover, link: p.url, from_ai: true });
                          setMsg(r);
                          if (!r) setPicks((ps) => (ps ?? []).filter((x) => x !== p));
                        }}
                      >
                        + Add
                      </button>
                      <button className="btn ghost" onClick={() => setPicks((ps) => (ps ?? []).filter((x) => x !== p))}>
                        No
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No new albums this time. Try again.</p>
            )}
          </div>
        )}
        {queue.length ? (
          <ul className="list mu-list">
            {queue.map((a) => (
              <AlbumRow key={a.id} a={a} act={act} />
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing on the list. Add an album, or take one from your top albums or the picks.</p>
        )}
      </section>

      {heard.length > 0 && (
        <section className="card">
          <details className="st-past" open={!queue.length}>
            <summary>Heard · {heard.length}</summary>
            <ul className="list mu-list">
              {heard.map((a) => (
                <AlbumRow key={a.id} a={a} act={act} />
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

function AlbumRow({ a, act }: { a: Album; act: Act }) {
  const [msg, setMsg] = useState("");
  const [note, setNote] = useState(a.note ?? "");
  const [open, setOpen] = useState(false);
  const link = a.link || a.lfm_url;
  return (
    <li className="mu-album">
      <Cover src={a.cover} name={a.title} />
      <span className="st-t">
        <b>{link ? <a href={link} target="_blank" rel="noreferrer">{a.title}</a> : a.title}</b>
        <small className="muted">
          {a.artist}
          {a.from_ai ? " · AI pick" : ""}
          {a.plays ? ` · played ${a.plays}×` : ""}
        </small>
        {a.status === "queue" && (a.plays ?? 0) >= 5 && <small className="mu-hint">Sounds like you&apos;ve heard it. Mark it heard?</small>}
        {a.status === "heard" && <Stars value={a.rating} label="Rating" onChange={async (v) => setMsg(await act("PATCH", { type: "album", id: a.id, rating: v }))} />}
        {a.note && !open && <small>{a.note}</small>}
        {open && (
          <form
            className="mu-inline"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await act("PATCH", { type: "album", id: a.id, note });
              setMsg(r);
              if (!r) setOpen(false);
            }}
          >
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" aria-label="Note" maxLength={400} />
            <button className="btn">Save</button>
          </form>
        )}
        {msg && <small className="err">{msg}</small>}
      </span>
      <span className="row-btns">
        {a.status === "queue" ? (
          <button className="btn" onClick={async () => setMsg(await act("PATCH", { type: "album", id: a.id, status: "heard" }))}>
            Heard ✓
          </button>
        ) : (
          <button className="btn ghost" onClick={async () => setMsg(await act("PATCH", { type: "album", id: a.id, status: "queue" }))}>
            Back to list
          </button>
        )}
        <button className="btn ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          Note
        </button>
        <button className="btn ghost danger" onClick={async () => setMsg(await act("DELETE", undefined, `?type=album&id=${a.id}`))} aria-label={`Remove ${a.title}`}>
          ✕
        </button>
      </span>
    </li>
  );
}

/* ---------- vinyl wishlist (Discogs) ---------- */

function Wishlist({ data, act, draft, onDraftUsed }: { data: Data; act: Act; draft: { artist: string; title: string } | null; onDraftUsed: () => void }) {
  const [adding, setAdding] = useState(Boolean(draft));
  const wanted = data.vinyl.filter((v) => !v.got);
  const got = data.vinyl.filter((v) => v.got);
  const spent = got.reduce((s, v) => s + (v.got_price ?? 0), 0);
  const under = wanted.filter((v) => priceState(v) === "under").length;
  return (
    <>
      <section className="card">
        <div className="st-head">
          <h2>Vinyl wishlist · {wanted.length}</h2>
          <button className="btn" onClick={() => setAdding((x) => !x)} aria-expanded={adding}>
            {adding ? "Close" : "+ Add record"}
          </button>
        </div>
        {under > 0 && (
          <p className="mu-good">
            {under === 1 ? "1 record is" : `${under} records are`} for sale at or under your price.
          </p>
        )}
        {adding && (
          <VinylForm
            search={data.configured.discogsSearch}
            draft={draft}
            onSave={async (f) => {
              const e = await act("POST", { type: "vinyl", ...f });
              if (!e) {
                setAdding(false);
                onDraftUsed();
              }
              return e;
            }}
          />
        )}
        {wanted.length ? (
          <ul className="list mu-list">
            {wanted.map((v) => (
              <VinylRow key={v.id} v={v} act={act} />
            ))}
          </ul>
        ) : (
          !adding && <p className="muted">No records yet. Paste a Discogs link and the price you&apos;d pay, and you get a push when a copy is for sale at or under it.</p>
        )}
      </section>
      {got.length > 0 && (
        <section className="card">
          <details className="st-past">
            <summary>
              Got · {got.length}
              {spent > 0 ? ` · ${eur(spent)} spent` : ""}
            </summary>
            <ul className="list mu-list">
              {got.map((v) => (
                <VinylRow key={v.id} v={v} act={act} />
              ))}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

function VinylForm({
  search,
  draft,
  onSave,
}: {
  search: boolean;
  draft: { artist: string; title: string } | null;
  onSave: (f: Record<string, unknown>) => Promise<string>;
}) {
  const [link, setLink] = useState("");
  const [artist, setArtist] = useState(draft?.artist ?? "");
  const [title, setTitle] = useState(draft?.title ?? "");
  const [max, setMax] = useState("");
  const [note, setNote] = useState("");
  const [found, setFound] = useState<DiscogsItem | null>(null);
  const [results, setResults] = useState<DiscogsItem[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const isDiscogs = /discogs\.com\/.*(release|master)\/\d+/i.test(link);
  // A pasted Discogs link is looked up at once, so the form shows which record it is.
  useEffect(() => {
    if (!isDiscogs) {
      setFound(null);
      return;
    }
    let live = true;
    send("GET", `/api/music?discogs=${encodeURIComponent(link)}`)
      .then((j) => {
        if (!live) return;
        setFound(j.item);
        setErr("");
      })
      .catch((e) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [link, isDiscogs]);
  return (
    <form
      className="st-form mu-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(await onSave(isDiscogs ? { link, max_price: max, note } : { link, artist, title, max_price: max, note }));
        setBusy(false);
      }}
    >
      <label className="wide">
        Discogs link
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.discogs.com/release/…" type="url" inputMode="url" maxLength={1000} />
      </label>
      {found && (
        <div className="wide mu-found">
          <Cover src={found.cover} name={found.title} />
          <span className="st-t">
            <b>
              {found.artist} – {found.title}
            </b>
            <small className="muted">
              {[found.format, found.year, found.country].filter(Boolean).join(" · ") || (found.kind === "master" ? "All versions (master)" : "")}
              {found.kind === "master" ? " · prices of its main release; a release link gives one pressing" : ""}
            </small>
          </span>
        </div>
      )}
      {!isDiscogs && (
        <>
          <label>
            Artist
            <input value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={200} required={!isDiscogs} />
          </label>
          <label>
            Record
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required={!isDiscogs} />
          </label>
          {search && (
            <div className="wide">
              <button
                type="button"
                className="btn ghost"
                disabled={!artist && !title}
                onClick={async () => {
                  setErr("");
                  try {
                    setResults((await send("GET", `/api/music?search=${encodeURIComponent(`${artist} ${title}`.trim())}`)).results);
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Find on Discogs
              </button>
              {results && (
                <ul className="list mu-list mu-results">
                  {results.length ? (
                    results.map((r) => (
                      <li key={`${r.kind}${r.id}`}>
                        <button type="button" className="mu-result" onClick={() => setLink(r.url)}>
                          <Cover src={r.cover} name={r.title} size={44} />
                          <span className="st-t">
                            <b>
                              {r.artist ? `${r.artist} – ` : ""}
                              {r.title}
                            </b>
                            <small className="muted">{[r.format, r.year, r.country].filter(Boolean).join(" · ")}</small>
                          </span>
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="muted">Nothing on vinyl found.</li>
                  )}
                </ul>
              )}
            </div>
          )}
        </>
      )}
      <label>
        I&apos;d pay up to (€)
        <input value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" placeholder="30" maxLength={10} />
      </label>
      <label>
        Note
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Colour, pressing…" maxLength={400} />
      </label>
      <div className="wide row-btns">
        <button className="btn" disabled={busy || (isDiscogs && !found)}>
          {busy ? "Adding…" : "Add to wishlist"}
        </button>
      </div>
      {!isDiscogs && <p className="wide muted small">Without a Discogs link there&apos;s no price check, only the list.</p>}
      {err && <p className="wide err">{err}</p>}
    </form>
  );
}

function VinylRow({ v, act }: { v: VinylOut; act: Act }) {
  const [open, setOpen] = useState(false);
  const [max, setMax] = useState(v.max_price != null ? String(v.max_price) : "");
  const [note, setNote] = useState(v.note ?? "");
  const [paid, setPaid] = useState(v.lowest != null ? String(v.lowest) : "");
  useEffect(() => setPaid(v.lowest != null ? String(v.lowest) : ""), [v.lowest]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const state = priceState(v);
  return (
    <li className="mu-vinyl">
      <button className="mu-sum" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Cover src={v.cover} name={v.title} />
        <span className="st-t">
          <b>
            {v.artist} – {v.title}
          </b>
          <small className="muted">{[v.format, v.year].filter(Boolean).join(" · ") || (v.release_id ? "" : "No Discogs link")}</small>
          {v.got ? (
            <small>Got it{v.got_price != null ? ` for ${eur(v.got_price)}` : ""}</small>
          ) : v.release_id ? (
            <small className="mu-price">
              {v.for_sale === 0 ? (
                <span>None for sale right now</span>
              ) : v.lowest != null ? (
                <span>
                  From <b>{money(v.lowest, v.currency)}</b>
                  {v.for_sale ? ` · ${v.for_sale} for sale` : ""}
                  {v.prev_lowest != null && v.prev_lowest !== v.lowest ? ` · was ${money(v.prev_lowest, v.currency)}` : ""}
                </span>
              ) : (
                <span className="muted">{v.check_error ?? "Price not read yet"}</span>
              )}
              {v.max_price != null && <span className={`mu-chip ${state ?? ""}`}>{state === "under" ? `Under your ${eur(v.max_price)}` : `You'd pay ${eur(v.max_price)}`}</span>}
            </small>
          ) : v.max_price != null ? (
            <small className="muted">You&apos;d pay {eur(v.max_price)}</small>
          ) : null}
        </span>
      </button>
      {open && (
        <div className="st-body">
          {v.note && <p>{v.note}</p>}
          {v.check_error && <p className="err">{v.check_error}</p>}
          {v.checked_at && !v.got && <p className="muted small">Price checked {ago(v.checked_at).toLowerCase()}, then about twice a day.</p>}
          <form
            className="st-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setMsg(await act("PATCH", { type: "vinyl", id: v.id, max_price: max, note }));
            }}
          >
            {!v.got && (
              <label>
                I&apos;d pay up to (€)
                <input value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" maxLength={10} />
              </label>
            )}
            <label>
              Note
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} />
            </label>
            <div className="wide row-btns">
              <button className="btn">Save</button>
            </div>
          </form>
          {!v.got && (
            <form
              className="mu-inline"
              onSubmit={async (e) => {
                e.preventDefault();
                setMsg(await act("PATCH", { type: "vinyl", id: v.id, got: true, got_price: paid }));
              }}
            >
              <input value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" placeholder="Paid €" aria-label="Price paid" maxLength={10} />
              <button className="btn">Got it ✓</button>
            </form>
          )}
          <div className="row-btns">
            {v.link && (
              <a className="btn ghost mu-a" href={v.link} target="_blank" rel="noreferrer">
                Discogs ↗
              </a>
            )}
            {!v.got && v.release_id && (
              <button
                className="btn ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setMsg(await act("POST", { type: "check", id: v.id }));
                  setBusy(false);
                }}
              >
                {busy ? "Checking…" : "Check price now"}
              </button>
            )}
            {v.got && (
              <button className="btn ghost" onClick={async () => setMsg(await act("PATCH", { type: "vinyl", id: v.id, got: false, got_price: null }))}>
                Back to wishlist
              </button>
            )}
            <button className="btn ghost danger" onClick={async () => setMsg(await act("DELETE", undefined, `?type=vinyl&id=${v.id}`))}>
              Remove
            </button>
          </div>
          {msg && <p className="err">{msg}</p>}
        </div>
      )}
    </li>
  );
}

/* ---------- Today ---------- */

type Card =
  | { show: false }
  | { show: true; last: { track: Track | null; week: number; weekCapped: boolean } | null; error: string | null; next: Album | null; under: VinylOut[] };

export function MusicCard({ onMore }: { onMore: (part?: string) => void }) {
  const [c, setC] = useState<Card | null>(null);
  useEffect(() => {
    send("GET", "/api/music?card=1")
      .then(setC)
      .catch(() => {});
  }, []);
  if (!c?.show) return null;
  const t = c.last?.track;
  return (
    <section className="card mu-card">
      <h2>Music</h2>
      <ul className="list mu-list">
        {t && (
          <li className="mu-track">
            <Cover src={t.cover} name={t.album || t.name} size={44} />
            <span className="st-t">
              <small className={t.nowPlaying ? "mu-live" : "muted"}>{t.nowPlaying ? "▶ Playing now" : `Last played · ${ago(t.at)}`}</small>
              <b>{t.name}</b>
              <small className="muted">
                {t.artist}
                {c.last ? ` · ${c.last.week}${c.last.weekCapped ? "+" : ""} plays in 7 days` : ""}
              </small>
            </span>
          </li>
        )}
        {c.under.map((v) => (
          <li key={v.id} className="mu-track">
            <Cover src={v.cover} name={v.title} size={44} />
            <span className="st-t">
              <small className="mu-good-t">Vinyl under your price</small>
              <b>
                {v.artist} – {v.title}
              </b>
              <small className="muted">
                From {money(v.lowest!, v.currency)} (you&apos;d pay {eur(v.max_price!)})
              </small>
            </span>
          </li>
        ))}
        {c.next && (
          <li className="mu-track">
            <Cover src={c.next.cover} name={c.next.title} size={44} />
            <span className="st-t">
              <small className="muted">Next to listen to</small>
              <b>{c.next.title}</b>
              <small className="muted">{c.next.artist}</small>
            </span>
          </li>
        )}
      </ul>
      <button className="link" onClick={() => onMore(c.under.length ? "vinyl" : t ? "listen" : "albums")}>
        Music →
      </button>
    </section>
  );
}
