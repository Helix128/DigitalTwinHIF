import { useCallback, useEffect, useRef, useState } from "react";
import { GeolocateControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { api } from "../../infrastructure/api/client";
import type { AreaMeta, GeoResult } from "../../domain/types";
import { LOCAL_STYLE, REMOTE_STYLE } from "./mapData";
setWorkerUrl(maplibreWorkerUrl);

/** Chile continental: [oeste, sur, este, norte]. */
const CHILE: [number, number, number, number] = [-76.5, -56, -66, -17.5];
const MAX_BOUNDS: [[number, number], [number, number]] = [[-92, -62], [-52, -8]];
type Ring = number[][];
type Pt = { lat: number; lon: number };
type Poly = { ring: Ring; box: [number, number, number, number] };

/** Duración de animación del mapa: 0 con prefers-reduced-motion. */
const motionMs = (ms: number) => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms);

/** MapLibre no entiende oklch(): se resuelve el token CSS a rgb() con un canvas. */
function token(name: string, alpha = 1): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return resolved;
  c.clearRect(0, 0, 1, 1);
  c.fillStyle = resolved;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
  return `rgba(${r},${g},${b},${(a / 255) * alpha})`;
}

const boxOf = (ring: Ring): Poly["box"] => {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};
/** Anillos exteriores de cualquier GeoJSON (Polygon, MultiPolygon, Feature, FeatureCollection). */
function outerRings(g: unknown): Ring[] {
  const o = g as { type?: string; coordinates?: unknown; geometry?: unknown; features?: unknown[]; geometries?: unknown[] } | null;
  if (!o) return [];
  if (o.type === "Polygon") return [(o.coordinates as Ring[])[0]];
  if (o.type === "MultiPolygon") return (o.coordinates as Ring[][]).map((p) => p[0]);
  if (o.type === "Feature") return outerRings(o.geometry);
  if (o.type === "FeatureCollection") return (o.features ?? []).flatMap(outerRings);
  if (o.type === "GeometryCollection") return (o.geometries ?? []).flatMap(outerRings);
  return [];
}
const inRing = (x: number, y: number, ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inChile = (polys: Poly[] | null, lon: number, lat: number) => {
  if (!polys?.length) return lon >= CHILE[0] && lon <= CHILE[2] && lat >= CHILE[1] && lat <= CHILE[3];
  return polys.some((p) => lon >= p.box[0] && lon <= p.box[2] && lat >= p.box[1] && lat <= p.box[3] && inRing(lon, lat, p.ring));
};
/** Polígono aproximado de un círculo geográfico. */
function circle(lon: number, lat: number, r: number, n = 64): Ring {
  const out: Ring = [];
  const dLat = r / 111_320, dLon = r / (111_320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; out.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]); }
  return out;
}
const fc = (features: unknown[]) => ({ type: "FeatureCollection" as const, features }) as never;
const shortLabel = (l: string) => l.split(",").slice(0, 3).join(",").trim();
const LABEL_ZOOM = 11;

export const NOT_CHILE = "Solo zonas dentro de Chile";

/**
 * Mapa para elegir un punto en cualquier parte de Chile. Oscurece lo que queda fuera del país,
 * dibuja el círculo de la zona y las zonas ya preparadas. Contenedor absolute/inset inline (MapLibre 6).
 */
export function LocationPicker({ value, zone, areas, onChange, onPlace }: {
  value: Pt | null; zone: { lat: number; lon: number; r: number } | null; areas: AreaMeta[]; onChange: (p: Pt) => void;
  onPlace?: (info: { address: string; comuna: string }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const cb = useRef(onChange); cb.current = onChange;
  const placeCb = useRef(onPlace); placeCb.current = onPlace;
  const polys = useRef<Poly[] | null>(null);
  const valueRef = useRef(value); valueRef.current = value;
  const zoneRef = useRef(zone); zoneRef.current = zone;
  const areasRef = useRef(areas); areasRef.current = areas;
  const labels = useRef<Marker[]>([]);
  const toastTimer = useRef(0);
  const [maskVersion, setMaskVersion] = useState(0);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [active, setActive] = useState(-1);
  const [note, setNote] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((t: string) => {
    setToast(t);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  /** Crea (si faltan) y actualiza fuentes/capas. Se repite en cada style.load. */
  const paint = useCallback(() => {
    const m = map.current;
    if (!m) return;
    try {
      const world: Ring = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
      const holes = polys.current?.length ? polys.current.map((p) => p.ring) : [[[CHILE[0], CHILE[1]], [CHILE[2], CHILE[1]], [CHILE[2], CHILE[3]], [CHILE[0], CHILE[3]], [CHILE[0], CHILE[1]]]];
      const mask = fc([{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ...holes] } }]);
      const zones = fc(areasRef.current.map((a) => ({ type: "Feature", properties: { id: a.id }, geometry: { type: "Polygon", coordinates: [circle(a.center[0], a.center[1], a.radius_m)] } })));
      const v = zoneRef.current;
      const sel = fc(v ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [circle(v.lon, v.lat, v.r)] } }] : []);
      const put = (id: string, data: unknown) => {
        const s = m.getSource(id) as { setData?: (d: unknown) => void } | undefined;
        if (s?.setData) s.setData(data); else m.addSource(id, { type: "geojson", data: data as never });
      };
      put("lp-mask", mask); put("lp-zones", zones); put("lp-sel", sel);
      if (!m.getLayer("lp-mask")) m.addLayer({ id: "lp-mask", type: "fill", source: "lp-mask", paint: { "fill-color": token("--ink"), "fill-opacity": 0.55 } });
      if (!m.getLayer("lp-zones-fill")) m.addLayer({ id: "lp-zones-fill", type: "fill", source: "lp-zones", paint: { "fill-color": token("--accent"), "fill-opacity": 0.06 } });
      if (!m.getLayer("lp-zones-line")) m.addLayer({ id: "lp-zones-line", type: "line", source: "lp-zones", paint: { "line-color": token("--accent"), "line-width": 1.5, "line-dasharray": [2, 2] } });
      if (!m.getLayer("lp-sel-fill")) m.addLayer({ id: "lp-sel-fill", type: "fill", source: "lp-sel", paint: { "fill-color": token("--accent"), "fill-opacity": 0.16 } });
      if (!m.getLayer("lp-sel-line")) m.addLayer({ id: "lp-sel-line", type: "line", source: "lp-sel", paint: { "line-color": token("--accent"), "line-width": 2.5 } });
    } catch { /* estilo aún no listo: se reintenta en style.load */ }
  }, []);

  /** Valida y entrega el punto; fuera de Chile no se coloca nada. */
  const tryPick = useCallback((lat: number, lon: number): boolean => {
    if (!inChile(polys.current, lon, lat)) { showToast(NOT_CHILE); return false; }
    setNote(null);
    cb.current({ lat: +lat.toFixed(6), lon: +lon.toFixed(6) });
    return true;
  }, [showToast]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const m = new MapLibreMap({
      container: el, style: REMOTE_STYLE, center: value ? [value.lon, value.lat] : undefined, zoom: value ? 13 : undefined,
      bounds: value ? undefined : CHILE, fitBoundsOptions: { padding: 24 }, maxBounds: MAX_BOUNDS, minZoom: 2.5, attributionControl: { compact: true },
    });
    map.current = m;
    m.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    const geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false });
    m.addControl(geo, "bottom-right");
    geo.on("geolocate", (e: unknown) => { const c = (e as { coords: GeolocationCoordinates }).coords; tryPick(c.latitude, c.longitude); });
    let ok = false;
    m.on("load", () => { ok = true; });
    m.on("style.load", paint);
    const t = window.setTimeout(() => { if (!ok) m.setStyle(LOCAL_STYLE); }, 4000);
    m.on("click", (e) => { tryPick(e.lngLat.lat, e.lngLat.lng); });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(el);
    return () => { window.clearTimeout(t); window.clearTimeout(toastTimer.current); ro.disconnect(); labels.current.forEach((l) => l.remove()); labels.current = []; m.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // contorno de Chile: si falla, se usa la caja de Chile
  useEffect(() => {
    let live = true;
    api.chileGeo().then((g) => {
      if (!live) return;
      const rings = outerRings(g).filter((r) => r.length > 3);
      polys.current = rings.length ? rings.map((ring) => ({ ring, box: boxOf(ring) })) : null;
      setMaskVersion((v) => v + 1);
    }).catch(() => { if (live) setMaskVersion((v) => v + 1); });
    return () => { live = false; };
  }, []);

  // máscara, zonas y círculo: se redibujan cuando cambian los datos
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (m.isStyleLoaded()) paint(); else m.once("load", paint);
  }, [maskVersion, areas, zone?.lat, zone?.lon, zone?.r, paint]);

  // nombres de zonas preparadas (solo al acercar)
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    labels.current.forEach((l) => l.remove());
    labels.current = areas.map((a) => {
      const div = document.createElement("div");
      div.className = "pointer-events-none max-w-40 truncate border border-accent bg-surface px-1.5 py-0.5 text-micro text-ink";
      div.textContent = a.name;
      div.hidden = m.getZoom() < LABEL_ZOOM;
      return new Marker({ element: div, anchor: "bottom" }).setLngLat([a.center[0], a.bbox[3]]).addTo(m);
    });
    const onZoom = () => labels.current.forEach((l) => { l.getElement().hidden = m.getZoom() < LABEL_ZOOM; });
    m.on("zoom", onZoom);
    return () => { m.off("zoom", onZoom); };
  }, [areas]);

  useEffect(() => {
    const m = map.current;
    if (!m || !value) return;
    if (!marker.current) {
      marker.current = new Marker({ color: token("--accent").replace(/,[^,]+\)$/, ")").replace("rgba", "rgb"), draggable: true }).setLngLat([value.lon, value.lat]).addTo(m);
      marker.current.on("dragend", () => {
        const l = marker.current!.getLngLat();
        if (!tryPick(l.lat, l.lng)) { const v = valueRef.current; if (v) marker.current!.setLngLat([v.lon, v.lat]); }
      });
    } else marker.current.setLngLat([value.lon, value.lat]);
    if (!m.getBounds().contains([value.lon, value.lat])) m.flyTo({ center: [value.lon, value.lat], zoom: 14, duration: motionMs(800) });
  }, [value?.lat, value?.lon, tryPick]);

  const search = async () => {
    const term = q.trim();
    if (term.length < 3) { setNote("Escribe al menos 3 letras."); setResults(null); return; }
    setBusy(true); setNote(null); setActive(-1);
    try {
      const r = await api.geocode(term);
      setResults(r);
      if (!r.length) setNote("No encontré ese lugar en Chile. Prueba con la calle y la comuna, o haz clic en el mapa.");
    } catch (e) {
      setResults(null);
      const status = (e as { status?: number }).status;
      setNote(status === 429 ? "Muchas búsquedas seguidas. Espera un momento y vuelve a intentar." : "No pude buscar ahora. Haz clic en el mapa para elegir el punto.");
    } finally { setBusy(false); }
  };

  const pick = (r: GeoResult) => {
    const m = map.current;
    setResults(null);
    if (!tryPick(r.lat, r.lon)) return;
    placeCb.current?.({ address: shortLabel(r.label), comuna: r.comuna ?? "" });
    if (!m) return;
    if (r.bbox) m.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]], { padding: 60, maxZoom: 15, duration: motionMs(800) });
    else m.flyTo({ center: [r.lon, r.lat], zoom: 14, duration: motionMs(800) });
  };

  const onKey = (e: React.KeyboardEvent) => {
    const n = results?.length ?? 0;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); setActive((a) => (a + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setActive((a) => (a <= 0 ? n - 1 : a - 1)); }
    else if (e.key === "Escape" && n) { e.stopPropagation(); setResults(null); }
    else if (e.key === "Enter") { e.preventDefault(); if (results && active >= 0) pick(results[active]); else void search(); }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-sunken" role="group" aria-label="Mapa para elegir la ubicación">
      <div ref={box} style={{ position: "absolute", inset: 0 }} />

      <div className="absolute left-3 top-3 z-10 w-[min(24rem,calc(100%-1.5rem))]">
        <div className="flex border border-line-strong bg-surface-elevated">
          <label htmlFor="lp-search" className="sr-only">Busca una dirección o ciudad de Chile</label>
          <input id="lp-search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} role="combobox" aria-expanded={!!results?.length} aria-controls="lp-list" aria-autocomplete="list" aria-activedescendant={active >= 0 ? `lp-opt-${active}` : undefined} autoComplete="off" placeholder="Busca una dirección o ciudad de Chile" className="min-w-0 flex-1 bg-transparent px-3 py-3 text-body text-ink outline-offset-[-2px] placeholder:text-ink-subtle" />
          <button type="button" onClick={() => { if (!busy) void search(); }} aria-disabled={busy || undefined} aria-busy={busy || undefined} className="border-l border-line-strong bg-accent px-3 text-body font-semibold text-accent-ink aria-disabled:opacity-60">{busy ? "Buscando…" : "Buscar"}</button>
        </div>
        {results && results.length > 0 && (
          <ul id="lp-list" role="listbox" aria-label="Resultados de la búsqueda" className="max-h-56 overflow-auto border border-t-0 border-line-strong bg-surface-elevated">
            {results.map((r, i) => (
              <li key={`${r.lat},${r.lon},${i}`} id={`lp-opt-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} onMouseEnter={() => setActive(i)} className={`cursor-pointer px-2.5 py-1.5 text-body ${i === active ? "bg-accent-soft text-ink" : "text-ink-muted"}`}>
                <span className="font-semibold text-ink">{shortLabel(r.label)}</span>
                {(r.comuna || r.region) && <span className="block text-meta text-ink-subtle">{[r.comuna, r.region].filter(Boolean).join(" · ")}</span>}
              </li>
            ))}
          </ul>
        )}
        {note && <p role="status" className="border border-t-0 border-line-strong bg-surface-elevated px-2.5 py-1.5 text-meta text-ink-muted">{note}</p>}
      </div>

      <div role="status" aria-live="polite" className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2">
        {toast && <p className="border border-negative bg-negative-soft px-3 py-1.5 text-body font-semibold text-ink">{toast}</p>}
      </div>

      <ul className="pointer-events-none absolute bottom-6 left-3 z-10 hidden gap-0.5 border border-line-strong bg-surface-elevated px-2 py-1.5 text-meta text-ink-muted sm:grid h-fit w-max" aria-label="Leyenda del mapa">
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 border-2 border-accent bg-accent-soft" />Zona elegida</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 border border-dashed border-accent" />Zona ya preparada</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 bg-ink opacity-55" />Fuera de Chile</li>
      </ul>
    </div>
  );
}
