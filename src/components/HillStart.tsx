"use client";

import { useEffect, useId, useState } from "react";
import { dist, fold, KIND_LABEL, KINDS, mapsPlace, parsePosition, type Kind, type Route, type StartAt } from "@/lib/hills";
import type { Start } from "@/lib/starts";
import { send } from "./hillsUi";

const got = new Map<string, Promise<Start[]>>();
/** The car parks around a summit; asked once per summit while the page is open. */
function useStarts(lat: number | null | undefined, lon: number | null | undefined): Start[] | null {
  const [list, setList] = useState<Start[] | null>(null);
  useEffect(() => {
    if (lat == null || lon == null) return setList([]);
    let dead = false;
    setList(null);
    const key = `${lat},${lon}`;
    if (!got.has(key)) {
      const p = send("GET", `/api/hills/starts?at=${key}`).then((j) => j.starts as Start[]);
      p.catch(() => got.delete(key));
      got.set(key, p);
    }
    got
      .get(key)!
      .then((s) => !dead && setList(s))
      .catch(() => !dead && setList([]));
    return () => {
      dead = true;
    };
  }, [lat, lon]);
  return list;
}

const close = (a: StartAt, b: StartAt) =>
  a.lat != null && a.lon != null && b.lat != null && b.lon != null ? dist([a.lat, a.lon], [b.lat, b.lon]) < 0.15 : fold(a.name) === fold(b.name);

/**
 * Where to start: the starts of saved routes, then car parks around the summit, or any other place by name or
 * position. Under it, the way to see the place on Google Maps.
 */
export function StartPick({ top, routes = [], value, onChange }: { top: { lat: number | null; lon: number | null } | null; routes?: Route[]; value: StartAt | null; onChange: (v: StartAt | null) => void }) {
  const near = useStarts(top?.lat, top?.lon);
  const id = useId();
  const [own, setOwn] = useState(false);
  const saved = routes
    .filter((r) => r.start_name)
    .map((r) => ({ name: r.start_name!, lat: r.start_lat, lon: r.start_lon }))
    .filter((s, i, a) => a.findIndex((x) => fold(x.name) === fold(s.name)) === i);
  const parks = (near ?? []).filter((s) => !saved.some((x) => fold(x.name) === fold(s.name)));
  const all: (StartAt & { post?: boolean })[] = [...saved, ...parks];
  const at = value ? all.findIndex((s) => close(s, value) && fold(s.name) === fold(value.name)) : -1;
  // While the list loads, a start that isn't on it yet isn't "another place".
  const typing = own || (!!value && at < 0 && near !== null);
  const picked = at >= 0 && !own ? parks[at - saved.length] : undefined;
  return (
    <div className="hl-start">
      <label htmlFor={id}>Starting point</label>
      <select
        id={id}
        value={typing ? "*" : at >= 0 ? String(at) : ""}
        onChange={(e) => {
          const v = e.target.value;
          setOwn(v === "*");
          const s = v === "" || v === "*" ? null : all[+v];
          onChange(s ? { name: s.name, lat: s.lat, lon: s.lon } : null);
        }}
      >
        <option value="">{near === null ? "Finding car parks…" : "Not set"}</option>
        {saved.length > 0 && (
          <optgroup label="From your routes">
            {saved.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
          </optgroup>
        )}
        {parks.length > 0 && (
          <optgroup label="Parking, nearest to the top first">
            {parks.map((s, i) => (
              <option key={i} value={saved.length + i}>
                {s.name} · {s.km} km {s.side}
                {s.fee ? ` · ${s.fee}` : ""}
              </option>
            ))}
          </optgroup>
        )}
        <option value="*">Another place…</option>
      </select>
      {typing && (
        <input
          value={value?.name ?? ""}
          maxLength={80}
          onChange={(e) => {
            const name = e.target.value;
            const p = parsePosition(name);
            setOwn(true);
            // A position read from a route's page stays while its name is corrected.
            onChange(name || value?.lat != null ? { name, lat: p?.[0] ?? value?.lat ?? null, lon: p?.[1] ?? value?.lon ?? null } : null);
          }}
          placeholder="Name, or a position like 46.3131, 14.4187"
          aria-label="Name or position of the starting point"
        />
      )}
      {value && (value.name || value.lat != null) && (
        <small className="muted">
          <a href={mapsPlace(value)} target="_blank" rel="noreferrer">
            {picked ? "See the parking on Google Maps ↗" : "See it on Google Maps ↗"}
          </a>
          {picked?.post ? " Signposted paths start here." : ""}
        </small>
      )}
    </div>
  );
}

export function KindPick({ value, onChange }: { value: Kind | null; onChange: (v: Kind | null) => void }) {
  return (
    <label>
      Kind of path
      <select value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as Kind | null)}>
        <option value="">Not set</option>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The route, the starting point and the kind of path of a trip, kept in step: a route brings its own start and
 * kind; a start more than a kilometre from the route's own means it's another way up.
 */
export type Way = { route: string; start: StartAt | null; kind: Kind | null };
export const wayOf = (r: Route | null | undefined): Way => ({
  route: r?.id ?? "",
  start: r && (r.start_name || r.start_lat != null) ? { name: r.start_name ?? "", lat: r.start_lat, lon: r.start_lon } : null,
  kind: r?.kind ?? null,
});
export function WayFields({ peak, value, onChange }: { peak: { lat: number | null; lon: number | null; routes: Route[] }; value: Way; onChange: (w: Way) => void }) {
  const { routes } = peak;
  return (
    <>
      {routes.length > 0 && (
        <label>
          Route
          <select
            value={value.route}
            onChange={(e) => {
              const r = routes.find((x) => x.id === e.target.value);
              onChange(r ? wayOf(r) : { ...value, route: "" });
            }}
          >
            <option value="">Not set</option>
            {routes.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <KindPick value={value.kind} onChange={(kind) => onChange({ ...value, kind })} />
      <StartPick
        top={peak}
        routes={routes}
        value={value.start}
        onChange={(start) => {
          const from = (r: Route) => (start ? close(wayOf(r).start ?? { name: "", lat: null, lon: null }, start) : false);
          const now = routes.find((r) => r.id === value.route);
          const s = now && wayOf(now).start;
          const far = !!start && !!s && start.lat != null && start.lon != null && s.lat != null && s.lon != null && dist([start.lat, start.lon], [s.lat, s.lon]) > 1;
          const other = !now || far ? routes.find(from) : undefined;
          onChange(other ? wayOf(other) : { ...value, start, route: far ? "" : value.route });
        }}
      />
    </>
  );
}
