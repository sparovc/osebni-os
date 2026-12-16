"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RADAR_SHAPES, RADAR_TOWNS, radarXY } from "@/lib/radarShapes";
import type {
  Severity,
  TrafficEvent,
  TrafficOptions,
  TrafficPrefs,
  TrafficView,
} from "@/lib/promet";
import { browserOptions } from "@/lib/trafficBrowser";
import dynamic from "next/dynamic";

const TrafficMap = dynamic(() => import("./TrafficMap"), {
  ssr: false,
  loading: () => <p className="muted small">Loading map…</p>,
});

// ---- shared types (match the API routes) -------------------------------------------

export type WxNow = {
  time: string;
  temp: number | null;
  text: string;
  icon: string;
  wind: number | null;
  gusts: number | null;
  dir: string;
  humidity: number | null;
};
export type WxHour = {
  time: string;
  temp: number | null;
  text: string;
  icon: string;
  rain: number | null;
  wind: number | null;
  dir: string;
};
export type WxDay = {
  date: string;
  min: number | null;
  max: number | null;
  text: string;
  icon: string;
  rain: number | null;
};
export type WxWarning = {
  level: number;
  color: string;
  type: string;
  headline: string;
  description: string;
  instruction: string;
  onset: string;
  expires: string;
  area: string;
};
export type Weather = {
  place: string;
  home?: string;
  lat?: number;
  lon?: number;
  source?: "ARSO" | "Open-Meteo";
  distanceKm?: number;
  updated?: string | null;
  now?: WxNow | null;
  hours?: WxHour[];
  days?: WxDay[];
  region?: string | null;
  warnings?: WxWarning[];
  error?: string;
};
type TEvent = TrafficEvent;
type Prefs = TrafficPrefs;
export type Traffic = TrafficView;
type Options = TrafficOptions;
type Radar = {
  bbox: [number, number, number, number];
  frames: { url: string; time: string }[];
  home: { lat: number; lon: number; place: string };
  error?: string;
};

const ICONS = "https://vreme.arso.gov.si/app/common/images/svg/weather/";
const hourFmt = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
const dayShort = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
});
const whenFmt = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const deg = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : `${Math.round(n)}°`;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (r.status === 401) {
    location.href = "/login";
    throw new Error("Sign in required");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

export function WxIcon({
  icon,
  text,
  size = 36,
}: {
  icon: string;
  text: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  if (!icon || broken)
    return (
      <span
        className="wx-icon none"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="wx-icon"
      src={`${ICONS}${icon}.svg`}
      alt={text}
      title={text}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setBroken(true)}
    />
  );
}

const dayName = (date: string, today: string) => {
  if (date === today) return "Today";
  const t = new Date(`${today}T12:00:00`);
  t.setDate(t.getDate() + 1);
  if (date === t.toISOString().slice(0, 10)) return "Tomorrow";
  return dayShort.format(new Date(`${date}T12:00:00`));
};

const LEVEL = ["", "Minor", "Yellow", "Orange", "Red"];
function WarningList({
  warnings,
  full = false,
}: {
  warnings: WxWarning[];
  full?: boolean;
}) {
  if (!warnings.length) return null;
  return (
    <ul className="wx-warn">
      {warnings.map((w, i) => (
        <li key={i} className={`lvl${w.level}`}>
          <b>
            <span className="lvl">{LEVEL[w.level] ?? w.color}</span>{" "}
            {w.headline
              .replace(/\s*\(Degree.*$/, "")
              .replace(/\s*-\s*Slovenia.*$/, "")}
          </b>
          <small>
            {w.onset ? whenFmt.format(new Date(w.onset)) : "now"} –{" "}
            {w.expires ? whenFmt.format(new Date(w.expires)) : "?"}
          </small>
          {full && w.description && (
            <span className="small">{w.description}</span>
          )}
          {full && w.instruction && (
            <span className="small muted">{w.instruction}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Compact weather card for the Today tab. */
export function WeatherCard({
  w,
  today,
  onMore,
}: {
  w: Weather | null;
  today: string;
  onMore: () => void;
}) {
  if (!w)
    return (
      <section className="card">
        <h2>Weather</h2>
        <p className="muted">Loading weather…</p>
      </section>
    );
  if (w.error || !w.now)
    return (
      <section className="card">
        <h2>Weather</h2>
        <p className="muted">Weather unavailable right now.</p>
      </section>
    );
  return (
    <section className="card wx-card">
      <h2>Weather · {w.place}</h2>
      <div className="wx-now">
        <WxIcon icon={w.now.icon} text={w.now.text} size={52} />
        <div className="wx-big">{deg(w.now.temp)}</div>
        <div className="small">
          <b>{w.now.text}</b>
          <br />
          Wind {w.now.dir} {w.now.wind ?? "–"} km/h · {w.now.humidity ?? "–"} %
        </div>
      </div>
      <WarningList warnings={(w.warnings ?? []).slice(0, 2)} />
      <ul className="wx-hours" aria-label="Next hours">
        {(w.hours ?? [])
          .filter((_, i) => i % 2 === 0)
          .slice(0, 6)
          .map((h) => (
            <li key={h.time}>
              <small>{hourFmt.format(new Date(h.time))}</small>
              <WxIcon icon={h.icon} text={h.text} size={28} />
              <b>{deg(h.temp)}</b>
            </li>
          ))}
      </ul>
      <ul className="list fc">
        {(w.days ?? []).slice(0, 3).map((d) => (
          <li key={d.date}>
            <span className="when">{dayName(d.date, today)}</span>
            <span className="what">{d.text}</span>
            <span>
              {deg(d.min)} / <b>{deg(d.max)}</b>
              {d.rain ? <small> {d.rain} mm</small> : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="small muted">
        Source: {w.source === "ARSO" ? "ARSO" : "Open-Meteo"} ·{" "}
        <button className="link" onClick={onMore}>
          Radar and 10 days →
        </button>
      </p>
    </section>
  );
}

const SEV: Record<Severity, string> = {
  closed: "Closed",
  accident: "Accident",
  jam: "Jam",
  roadworks: "Roadworks",
  other: "Info",
};

function EventList({ events, limit }: { events: TEvent[]; limit?: number }) {
  const list = limit ? events.slice(0, limit) : events;
  return (
    <ul className="tr-events">
      {list.map((e) => (
        <li key={e.id} className={`sev-${e.severity}`}>
          <span className="tr-badge">{SEV[e.severity]}</span>
          <span className="what">
            <b>
              {e.road ? `${e.road} · ` : ""}
              {e.title}
            </b>
            {!limit && e.description && <small>{e.description}</small>}
            <small>
              {[
                e.queueKm ? `${e.queueKm} km queue` : "",
                e.delayMin ? `+${e.delayMin} min` : "",
                e.distanceKm !== undefined
                  ? `${e.distanceKm} km from home`
                  : "",
                e.to ? `until ${whenFmt.format(new Date(e.to))}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Compact traffic card for the Today tab. */
export function TrafficCard({
  t,
  onMore,
}: {
  t: Traffic | null;
  onMore: () => void;
}) {
  const set = t && (t.prefs.roads.length > 0 || t.prefs.radiusKm > 0);
  return (
    <section className="card">
      <h2>
        Traffic{t?.prefs.roads.length ? ` · ${t.prefs.roads.join(", ")}` : ""}
      </h2>
      {!t ? (
        <p className="muted">Loading traffic…</p>
      ) : t.events === null ? (
        <PrometMap />
      ) : !set ? (
        <p className="muted small">
          Choose your roads to see closures and jams here.
        </p>
      ) : t.events.length === 0 ? (
        <p className="muted small">
          No closures or jams on your roads
          {t.prefs.radiusKm ? ` or within ${t.prefs.radiusKm} km` : ""}.
        </p>
      ) : (
        <EventList events={t.events} limit={4} />
      )}
      {t?.travel && t.travel.length > 0 && (
        <ul className="list tr-times">
          {t.travel.slice(0, 3).map((r) => (
            <li key={r.id} className={`st-${r.status}`}>
              <span className="what">{r.route}</span>
              <span>
                {r.closed ? "closed" : r.text || `${r.minutes} min`}
                {r.delayMin > 0 ? <small> +{r.delayMin} min</small> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">
        Source: promet.si ·{" "}
        <button className="link" onClick={onMore}>
          {set ? "All traffic →" : "Choose roads →"}
        </button>
      </p>
    </section>
  );
}

function CamImg({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (failed)
    return (
      <div className="tr-cam-off small muted">
        Camera image unavailable right now.
      </div>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={`Traffic camera ${title}`}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

// ---- promet.si map widget ---------------------------------------------------------------

/**
 * promet.si's official "stanje na cestah" map widget (from promet.si/sl/vkljucki-razvijalci).
 * It loads in the visitor's browser, so it works although promet.si blocks our servers.
 * Its script runs in a sandboxed frame without our origin, so it cannot touch the app.
 */
const PROMET_WIDGET_ID = "5771a219-a270-4e04-8581-07841ea6661d";
const PROMET_WIDGET_EQ =
  "08132E6B663A5C7DB9829F3E2B2C783308783B7AA78421F1318E8488B054C01EC067635C25514812811DCEF4F2AC8D2D09636481";
const PROMET_WIDGET = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden}
</style></head><body>
<div id="__rPrometSiReservedGlobalContainerDivId_${PROMET_WIDGET_ID}"></div>
<script>var __rPrometSiReservedGlobalTaskObj={v:1,id:"${PROMET_WIDGET_ID}",w:720,h:450,lng:"sl_SI",eq:"${PROMET_WIDGET_EQ}"};</script>
<script src="https://www.promet.si/dc/public.map.code"></script>
</body></html>`;

/** The widget has a fixed size (720 × 498 px); scale the whole frame to the card's width. */
const PW = 720;
const PH = 498;

export function PrometMap() {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setScale(Math.min(1, e.contentRect.width / PW)),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="promet-wrap" style={{ height: PH * scale }}>
      <iframe
        className="promet-map"
        title="Traffic map of Slovenia from promet.si"
        srcDoc={PROMET_WIDGET}
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
        loading="lazy"
        width={PW}
        height={PH}
        style={{ transform: `scale(${scale})` }}
      />
    </div>
  );
}

const PROMET_CALENDAR = "https://www.promet.si/sl/prometni-koledar";

// ---- Windy map --------------------------------------------------------------------------

const WINDY = {
  wind: "Wind",
  temp: "Temperature",
  rain: "Rain",
  clouds: "Clouds",
  radar: "Radar",
} as const;

/** Windy's free interactive map (ECMWF forecast), centred on the user's home. */
function WindyMap({ lat, lon }: { lat: number; lon: number }) {
  const [overlay, setOverlay] = useState<keyof typeof WINDY>("wind");
  const q = new URLSearchParams({
    type: "map",
    location: "coordinates",
    metricRain: "mm",
    metricTemp: "°C",
    metricWind: "km/h",
    zoom: "7",
    overlay,
    product: overlay === "radar" ? "radar" : "ecmwf",
    level: "surface",
    lat: lat.toFixed(3),
    lon: lon.toFixed(3),
    detailLat: lat.toFixed(3),
    detailLon: lon.toFixed(3),
    marker: "true",
    message: "true",
  });
  return (
    <>
      <div className="radar-layers" role="group" aria-label="Windy layer">
        {(Object.keys(WINDY) as (keyof typeof WINDY)[]).map((k) => (
          <button
            key={k}
            className={`chip${overlay === k ? " on" : ""}`}
            aria-pressed={overlay === k}
            onClick={() => setOverlay(k)}
          >
            {WINDY[k]}
          </button>
        ))}
      </div>
      <iframe
        key={overlay}
        className="windy"
        title={`Windy weather map: ${WINDY[overlay]}`}
        src={`https://embed.windy.com/embed.html?${q}`}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
      <p className="small muted">
        Interactive forecast map · Windy.com (ECMWF)
      </p>
    </>
  );
}

// ---- radar ------------------------------------------------------------------------------

/**
 * ARSO draws the edge of its radar area as a red line and sends transparent pictures.
 * Remove that line (red pixels near the picture's edge) and note whether any rain is left.
 */
async function cleanFrame(
  url: string,
  clouds: boolean,
): Promise<{ src: string; rain: boolean }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return { src: url, rain: true };
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  const edge = 32;
  // Clouds come as white; on a light map draw them slate grey so they show.
  const tint =
    clouds && !matchMedia("(prefers-color-scheme: dark)").matches
      ? [96, 108, 130]
      : null;
  let wet = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const k = (y * c.width + x) * 4;
      if (px[k + 3] === 0) continue;
      const nearEdge =
        x < edge || y < edge || x >= c.width - edge || y >= c.height - edge;
      // Red, or red blended into white cloud.
      if (
        nearEdge &&
        px[k] > 90 &&
        px[k] - px[k + 1] > 50 &&
        px[k] - px[k + 2] > 50
      )
        px[k + 3] = 0;
      else {
        if (px[k + 3] > 40) wet++;
        if (tint) [px[k], px[k + 1], px[k + 2]] = tint;
      }
    }
  }
  g.putImageData(d, 0, 0);
  const blob = await new Promise<Blob | null>((res) =>
    c.toBlob(res, "image/png"),
  );
  // A few stray pixels are radar noise, not rain.
  return { src: blob ? URL.createObjectURL(blob) : url, rain: wet > 25 };
}

const LAYERS = {
  rain: { label: "Rain", note: "Precipitation radar, last 2 hours · ARSO" },
  clouds: {
    label: "Clouds",
    note: "Cloud cover from satellite, with a 1-hour forecast · ARSO",
  },
} as const;

function RadarView() {
  const [layer, setLayer] = useState<keyof typeof LAYERS>("rain");
  const [r, setR] = useState<Radar | null>(null);
  const [frames, setFrames] = useState<
    { src: string; rain: boolean; time: string }[] | null
  >(null);
  const [err, setErr] = useState("");
  const [i, setI] = useState(0);
  const [play, setPlay] = useState(true);
  useEffect(() => {
    let urls: string[] = [];
    let live = true;
    setFrames(null);
    setErr("");
    getJson<Radar>(`/api/radar?layer=${layer}`)
      .then(async (x) => {
        setR(x);
        const done = await Promise.all(
          x.frames.map(async (f) => {
            try {
              return {
                ...(await cleanFrame(f.url, layer === "clouds")),
                time: f.time,
              };
            } catch {
              return { src: f.url, rain: true, time: f.time };
            }
          }),
        );
        urls = done.map((f) => f.src).filter((s) => s.startsWith("blob:"));
        if (!live) return urls.forEach((u) => URL.revokeObjectURL(u));
        setFrames(done);
        setI(done.length - 1);
      })
      .catch((e) => setErr((e as Error).message));
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [layer]);
  useEffect(() => {
    if (!frames || !play || frames.length < 2) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = setInterval(() => setI((x) => (x + 1) % frames.length), 450);
    return () => clearInterval(t);
  }, [frames, play]);
  const tabs = (
    <div className="radar-layers" role="group" aria-label="Map layer">
      {(Object.keys(LAYERS) as (keyof typeof LAYERS)[]).map((k) => (
        <button
          key={k}
          className={`chip${layer === k ? " on" : ""}`}
          aria-pressed={layer === k}
          onClick={() => setLayer(k)}
        >
          {LAYERS[k].label}
        </button>
      ))}
    </div>
  );
  if (err)
    return (
      <>
        {tabs}
        <p className="muted small">Map unavailable: {err}</p>
      </>
    );
  if (!r || !frames)
    return (
      <>
        {tabs}
        <p className="muted small">Loading map…</p>
      </>
    );
  const f = frames[i];
  const [hx, hy] = radarXY(r.home.lat, r.home.lon, r.bbox);
  const towns = RADAR_TOWNS.map((t) => ({
    ...t,
    xy: radarXY(t.lat, t.lon, r.bbox),
  })).filter((t) => Math.hypot(t.xy[0] - hx, t.xy[1] - hy) > 40);
  const anyRain = frames.some((x) => x.rain);
  const ahead = f && new Date(f.time).getTime() > Date.now() + 60e3;
  return (
    <figure className="radar">
      {tabs}
      <div className="radar-box">
        <svg viewBox="0 0 800 600" className="radar-map" aria-hidden="true">
          {(Object.keys(RADAR_SHAPES) as (keyof typeof RADAR_SHAPES)[]).map(
            (k) => (
              <path
                key={k}
                d={RADAR_SHAPES[k]}
                className={k === "SI" ? "si" : "nb"}
              />
            ),
          )}
          {towns.map((t) => (
            <g key={t.name} className="town">
              <circle cx={t.xy[0]} cy={t.xy[1]} r="3.5" />
              <text x={t.xy[0] + 7} y={t.xy[1] + 5}>
                {t.name}
              </text>
            </g>
          ))}
        </svg>
        {/* All frames stay in the page so the loop doesn't flicker. */}
        {frames.map((fr, k) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={fr.time}
            src={fr.src}
            alt=""
            className="radar-img"
            style={{ opacity: k === i ? 1 : 0 }}
          />
        ))}
        <svg viewBox="0 0 800 600" className="radar-pin" aria-hidden="true">
          <circle cx={hx} cy={hy} r="9" />
          <text x={hx + 14} y={hy + 6}>
            {r.home.place}
          </text>
        </svg>
        {layer === "rain" && !anyRain && (
          <button className="radar-dry" onClick={() => setLayer("clouds")}>
            No rain or snow in the last 2 hours · show clouds
          </button>
        )}
        {layer === "clouds" && !anyRain && (
          <p className="radar-dry">Clear skies over the whole area.</p>
        )}
      </div>
      <figcaption className="radar-bar">
        <button
          className="btn ghost"
          onClick={() => setPlay((p) => !p)}
          aria-pressed={play}
        >
          {play ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          min={0}
          max={frames.length - 1}
          value={i}
          onChange={(e) => {
            setPlay(false);
            setI(Number(e.target.value));
          }}
          aria-label="Radar time"
        />
        <span className="small">
          {f ? hourFmt.format(new Date(f.time)) : ""}
          {ahead ? " (forecast)" : ""}
        </span>
      </figcaption>
      <p className="small muted">{LAYERS[layer].note}</p>
    </figure>
  );
}

// ---- traffic settings ----------------------------------------------------------------

function TrafficSettings({
  prefs,
  onSaved,
}: {
  prefs: Prefs;
  onSaved: (p: Prefs) => void;
}) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [roads, setRoads] = useState(prefs.roads.join(", "));
  const [radius, setRadius] = useState(prefs.radiusKm);
  const [routes, setRoutes] = useState(prefs.routes);
  const [cams, setCams] = useState(prefs.cameras);
  const [camQ, setCamQ] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    getJson<Options>("/api/traffic/options")
      // promet.si usually refuses our server; then ask it from the browser.
      .then((o) => (o.error ? browserOptions() : o))
      .then(setOpts)
      .catch((e) =>
        setOpts({
          roads: [],
          routes: [],
          cameras: [],
          error: (e as Error).message,
        }),
      );
  }, []);
  const toggle = (
    list: string[],
    set: (l: string[]) => void,
    id: string,
    max: number,
  ) =>
    set(
      list.includes(id)
        ? list.filter((x) => x !== id)
        : list.length >= max
          ? list
          : [...list, id],
    );
  async function save() {
    try {
      const p = await getJson<Prefs>("/api/traffic/prefs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roads: roads.split(/[,\s]+/).filter(Boolean),
          radiusKm: radius,
          routes,
          cameras: cams,
        }),
      });
      setRoads(p.roads.join(", "));
      setMsg("Saved.");
      onSaved(p);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  const camList = (opts?.cameras ?? []).filter(
    (c) =>
      !camQ ||
      `${c.title} ${c.region}`.toLowerCase().includes(camQ.toLowerCase()),
  );
  return (
    <div className="tr-set">
      <label>
        Your roads{" "}
        <small className="muted">
          e.g. A2, H3, A1 (motorways A, expressways H)
        </small>
        <input
          value={roads}
          onChange={(e) => setRoads(e.target.value)}
          placeholder="A2, H3"
        />
      </label>
      {opts && opts.roads.length > 0 && (
        <div className="chips">
          {opts.roads.map((r) => (
            <button
              key={r}
              type="button"
              className={`chip ${
                roads
                  .toUpperCase()
                  .split(/[,\s]+/)
                  .includes(r)
                  ? "on"
                  : ""
              }`}
              onClick={() => {
                const l = roads
                  .toUpperCase()
                  .split(/[,\s]+/)
                  .filter(Boolean);
                setRoads(
                  (l.includes(r) ? l.filter((x) => x !== r) : [...l, r]).join(
                    ", ",
                  ),
                );
              }}
            >
              {r}
            </button>
          ))}
        </div>
      )}
      <label>
        <span>
          Also show everything within <b>{radius} km</b> of home
        </span>
        <input
          type="range"
          min={0}
          max={50}
          step={5}
          value={radius}
          onChange={(e) => setRadius(Number(e.target.value))}
        />
      </label>
      <fieldset>
        <legend>Travel times to follow ({routes.length}/8)</legend>
        {opts?.error && !opts.routes.length ? (
          <p className="err small">{opts.error}</p>
        ) : null}
        <div className="chips">
          {(opts?.routes ?? []).map((r) => (
            <button
              key={r.id}
              type="button"
              className={`chip ${routes.includes(r.id) ? "on" : ""}`}
              aria-pressed={routes.includes(r.id)}
              onClick={() => toggle(routes, setRoutes, r.id, 8)}
            >
              {r.route}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Cameras ({cams.length}/6)</legend>
        <input
          type="search"
          placeholder="Find a camera, e.g. Karavanke"
          value={camQ}
          onChange={(e) => setCamQ(e.target.value)}
        />
        <ul className="list tr-camlist">
          {camList.slice(0, 40).map((c) => (
            <li key={c.id}>
              <label>
                <input
                  type="checkbox"
                  checked={cams.includes(c.id)}
                  onChange={() => toggle(cams, setCams, c.id, 6)}
                />{" "}
                {c.title}
                {c.region && <small> · {c.region}</small>}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="row-btns">
        <button className="btn" onClick={save}>
          Save
        </button>
        {msg && (
          <span className="small" role="status">
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}

// ---- the Outside tab -------------------------------------------------------------------

export default function Outside({
  w,
  today,
  traffic,
  reloadTraffic,
}: {
  w: Weather | null;
  today: string;
  traffic: Traffic | null;
  reloadTraffic: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [stamp, setStamp] = useState(() => Date.now());
  const needsSetup =
    traffic &&
    !traffic.prefs.roads.length &&
    !traffic.prefs.radiusKm &&
    !traffic.prefs.routes.length &&
    !traffic.prefs.cameras.length;
  const refreshCams = useCallback(() => setStamp(Date.now()), []);
  useEffect(() => {
    const t = setInterval(refreshCams, 120_000);
    return () => clearInterval(t);
  }, [refreshCams]);
  const days = useMemo(() => w?.days ?? [], [w]);
  const lo = Math.min(...days.map((d) => d.min ?? 99));
  const hi = Math.max(...days.map((d) => d.max ?? -99));
  return (
    <div className="grid outside">
      <div className="outside-col">
        <section className="card">
          <h2>Weather · {w?.place ?? "…"}</h2>
          {!w ? (
            <p className="muted">Loading weather…</p>
          ) : w.error || !w.now ? (
            <p className="muted">Weather unavailable right now.</p>
          ) : (
            <>
              <div className="wx-now">
                <WxIcon icon={w.now.icon} text={w.now.text} size={64} />
                <div className="wx-big">{deg(w.now.temp)}</div>
                <div className="small">
                  <b>{w.now.text}</b>
                  <br />
                  Wind {w.now.dir} {w.now.wind ?? "–"} km/h
                  {w.now.gusts ? `, gusts ${w.now.gusts}` : ""} · Humidity{" "}
                  {w.now.humidity ?? "–"} %
                  <br />
                  <span className="muted">
                    Measured {hourFmt.format(new Date(w.now.time))}
                    {w.source === "ARSO" && w.home && w.place !== w.home
                      ? ` · nearest ARSO place to ${w.home}`
                      : ""}
                  </span>
                </div>
              </div>
              {w.warnings && w.warnings.length > 0 ? (
                <>
                  <h3>Warnings · {w.region}</h3>
                  <WarningList warnings={w.warnings} full />
                </>
              ) : w.source === "ARSO" ? (
                <p className="small muted">
                  No ARSO warnings for {w.region ?? "your region"}.
                </p>
              ) : null}
              <h3>Next 24 hours</h3>
              <ul className="wx-hours scroll" aria-label="Next 24 hours">
                {(w.hours ?? []).map((h) => (
                  <li key={h.time}>
                    <small>{hourFmt.format(new Date(h.time))}</small>
                    <WxIcon icon={h.icon} text={h.text} size={30} />
                    <b>{deg(h.temp)}</b>
                    <small className="muted">
                      {h.rain ? `${h.rain} mm` : " "}
                    </small>
                  </li>
                ))}
              </ul>
              <h3>{days.length} days</h3>
              <ul className="wx-days">
                {days.map((d) => (
                  <li key={d.date}>
                    <span className="when">{dayName(d.date, today)}</span>
                    <WxIcon icon={d.icon} text={d.text} size={28} />
                    <span className="what small">
                      {d.text}
                      {d.rain ? ` · ${d.rain} mm` : ""}
                    </span>
                    <span
                      className="wx-range"
                      aria-label={`${d.min}° to ${d.max}°`}
                    >
                      <small>{deg(d.min)}</small>
                      <span className="bar">
                        <span
                          style={{
                            left: `${(((d.min ?? lo) - lo) / Math.max(1, hi - lo)) * 100}%`,
                            right: `${100 - (((d.max ?? hi) - lo) / Math.max(1, hi - lo)) * 100}%`,
                          }}
                        />
                      </span>
                      <b>{deg(d.max)}</b>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="small muted">
                Source:{" "}
                {w.source === "ARSO"
                  ? "ARSO (Slovenian Environment Agency)"
                  : "Open-Meteo"}
              </p>
            </>
          )}
        </section>
        {w?.lat != null && w?.lon != null && (
          <section className="card">
            <h2>Weather map</h2>
            <WindyMap lat={w.lat} lon={w.lon} />
          </section>
        )}
      </div>

      <div className="outside-col">
        <section className="card">
          <h2>Radar</h2>
          <RadarView />
        </section>

        <section className="card">
          <div className="head">
            <h2>Traffic</h2>
            <button
              className="btn ghost"
              onClick={() => setEditing((e) => !e)}
              aria-expanded={editing || !!needsSetup}
            >
              {editing ? "Close" : "Your roads"}
            </button>
          </div>
          {traffic && (editing || needsSetup) && (
            <TrafficSettings
              prefs={traffic.prefs}
              onSaved={() => {
                setEditing(false);
                reloadTraffic();
              }}
            />
          )}
          {!traffic ? (
            <p className="muted">Loading traffic…</p>
          ) : traffic.events === null ? (
            <p className="muted small">
              Details for your roads are unavailable: promet.si doesn&apos;t
              answer our server right now.
            </p>
          ) : needsSetup ? null : traffic.events.length === 0 ? (
            <p className="muted small">
              No closures, jams or works on{" "}
              {traffic.prefs.roads.join(", ") || "your roads"}
              {traffic.prefs.radiusKm
                ? ` or within ${traffic.prefs.radiusKm} km of ${traffic.home}`
                : ""}
              .
            </p>
          ) : (
            <EventList events={traffic.events} />
          )}
          {traffic?.travel && traffic.travel.length > 0 && (
            <>
              <h3>Travel times</h3>
              <ul className="list tr-times">
                {traffic.travel.map((r) => (
                  <li key={r.id} className={`st-${r.status}`}>
                    <span className="what">{r.route}</span>
                    <span>
                      {r.closed ? "closed" : r.text || `${r.minutes} min`}
                      {r.delayMin > 0 ? (
                        <small> +{r.delayText || `${r.delayMin} min`}</small>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {traffic?.cameras && traffic.cameras.length > 0 && (
            <>
              <h3>Cameras</h3>
              <div className="tr-cams">
                {traffic.cameras.map((c) => (
                  <figure key={c.id}>
                    <CamImg
                      src={`${c.src}${c.src.includes("?") ? "&" : "?"}t=${stamp}`}
                      title={c.title}
                    />
                    <figcaption className="small">{c.title}</figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}
          <h3>Map</h3>
          {traffic && traffic.events !== null ? (
            <TrafficMap t={traffic} />
          ) : (
            <PrometMap />
          )}
          <p className="small muted">
            Source: promet.si (DARS, DRSI) ·{" "}
            <a href={PROMET_CALENDAR} target="_blank" rel="noreferrer">
              Traffic calendar (busy days) →
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
