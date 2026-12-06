import { useCallback, useEffect, useRef, useState } from "react";
import { LngLatBounds, Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { api } from "../../infrastructure/api/client";
import type { CoverageCollection, GeoResult } from "../../domain/types";
import { LOCAL_STYLE, REMOTE_STYLE } from "./mapData";
setWorkerUrl(maplibreWorkerUrl);

/** Chile continental: [oeste, sur, este, norte]. */
const CHILE: [number, number, number, number] = [-76.5, -56, -66, -17.5];
type Box = [number, number, number, number];
type Pt = { lat: number; lon: number };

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

const boxOf = (ring: number[][]): Box => {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const touches = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
/** Une cajas que se solapan para que los huecos de la máscara no se crucen. */
function mergeBoxes(boxes: Box[]): Box[] {
  const out = boxes.map((b) => [...b] as Box);
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < out.length && !again; i++)
      for (let j = i + 1; j < out.length && !again; j++)
        if (touches(out[i], out[j])) {
          const a = out[i], b = out[j];
          out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
          out.splice(j, 1);
          again = true;
        }
  }
  return out;
}
const ringOf = ([x0, y0, x1, y1]: Box) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const shortLabel = (l: string) => l.split(",").slice(0, 3).join(",").trim();

function drawCoverage(m: MapLibreMap, cov: CoverageCollection) {
  const boxes = cov.features.map((f) => boxOf(f.geometry.coordinates[0]));
  const mask = {
    type: "Feature" as const, properties: {},
    geometry: { type: "Polygon" as const, coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...mergeBoxes(boxes).map((b) => ringOf(b).reverse())] },
  };
  const points = { type: "FeatureCollection" as const, features: cov.features.map((_f, i) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: [(boxes[i][0] + boxes[i][2]) / 2, (boxes[i][1] + boxes[i][3]) / 2] } })) };
  for (const id of ["cov-pt", "cov-line", "cov-mask"]) if (m.getLayer(id)) m.removeLayer(id);
  for (const id of ["cov-pts", "cov-zones", "cov-maskSrc"]) if (m.getSource(id)) m.removeSource(id);
  m.addSource("cov-maskSrc", { type: "geojson", data: mask });
  m.addSource("cov-zones", { type: "geojson", data: cov as never });
  m.addSource("cov-pts", { type: "geojson", data: points });
  m.addLayer({ id: "cov-mask", type: "fill", source: "cov-maskSrc", paint: { "fill-color": token("--ink"), "fill-opacity": 0.45 } });
  m.addLayer({ id: "cov-line", type: "line", source: "cov-zones", paint: { "line-color": token("--accent"), "line-width": 2 } });
  m.addLayer({ id: "cov-pt", type: "circle", source: "cov-pts", maxzoom: 11, paint: { "circle-radius": 6, "circle-color": token("--accent"), "circle-stroke-color": token("--surface"), "circle-stroke-width": 2 } });
}

/**
 * Mapa para elegir una ubicación (clic, marcador arrastrable o buscador de direcciones de Chile).
 * Sombrea lo que no tiene red simulable. Contenedor absolute/inset inline (MapLibre 6).
 */
export function LocationPicker({ value, onChange, onPlace }: { value: Pt | null; onChange: (p: Pt) => void; onPlace?: (info: { address: string; comuna: string }) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  const placeCb = useRef(onPlace);
  placeCb.current = onPlace;
  const covRef = useRef<CoverageCollection | null>(null);
  const labels = useRef<Marker[]>([]);
  const [cov, setCov] = useState<CoverageCollection | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [active, setActive] = useState(-1);
  const [note, setNote] = useState<string | null>(null);

  const paint = useCallback(() => {
    const m = map.current, c = covRef.current;
    if (!m || !c || !c.features.length) return;
    try { drawCoverage(m, c); } catch { /* estilo aún no listo: se reintenta en style.load */ }
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const m = new MapLibreMap({ container: el, style: REMOTE_STYLE, center: value ? [value.lon, value.lat] : undefined, zoom: value ? 15 : undefined, bounds: value ? undefined : CHILE, fitBoundsOptions: { padding: 8 }, attributionControl: { compact: true } });
    map.current = m;
    let ok = false;
    m.on("load", () => { ok = true; });
    m.on("style.load", paint);
    const t = window.setTimeout(() => { if (!ok) m.setStyle(LOCAL_STYLE); }, 4000);
    m.on("click", (e) => { setNote(null); cb.current({ lat: +e.lngLat.lat.toFixed(6), lon: +e.lngLat.lng.toFixed(6) }); });
    const ro = new ResizeObserver(() => m.resize());
    ro.observe(el);
    return () => { window.clearTimeout(t); ro.disconnect(); labels.current.forEach((l) => l.remove()); labels.current = []; m.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // cobertura: si falla, el mapa sigue usable sin sombreado
  useEffect(() => {
    let live = true;
    api.coverage().then((c) => { if (live) setCov(c); }).catch(() => { /* sin sombreado */ });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    covRef.current = cov;
    const m = map.current;
    if (!m || !cov) return;
    if (m.isStyleLoaded()) paint(); else m.once("load", paint);
    labels.current.forEach((l) => l.remove());
    labels.current = cov.features.map((f) => {
      const b = boxOf(f.geometry.coordinates[0]);
      const div = document.createElement("div");
      div.className = "pointer-events-none max-w-40 border border-accent bg-surface px-1.5 py-0.5 text-[0.6875rem] font-semibold leading-tight text-ink";
      div.textContent = f.properties.name;
      div.hidden = m.getZoom() < 12;
      return new Marker({ element: div, anchor: "bottom" }).setLngLat([(b[0] + b[2]) / 2, b[3]]).addTo(m);
    });
    const onZoom = () => labels.current.forEach((l) => { l.getElement().hidden = m.getZoom() < 12; });
    m.on("zoom", onZoom);
    return () => { m.off("zoom", onZoom); };
  }, [cov, paint]);

  useEffect(() => {
    const m = map.current;
    if (!m || !value) return;
    if (!marker.current) {
      marker.current = new Marker({ color: token("--accent").replace(/,[^,]+\)$/, ")").replace("rgba", "rgb"), draggable: true }).setLngLat([value.lon, value.lat]).addTo(m);
      marker.current.on("dragend", () => { const l = marker.current!.getLngLat(); cb.current({ lat: +l.lat.toFixed(6), lon: +l.lng.toFixed(6) }); });
    } else marker.current.setLngLat([value.lon, value.lat]);
  }, [value?.lat, value?.lon]);

  const showZones = () => {
    const m = map.current;
    if (!m || !cov?.features.length) return;
    const b = new LngLatBounds();
    for (const f of cov.features) { const x = boxOf(f.geometry.coordinates[0]); b.extend([x[0], x[1]]); b.extend([x[2], x[3]]); }
    m.fitBounds(b, { padding: 60, maxZoom: 14, duration: 600 });
  };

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
    cb.current({ lat: +r.lat.toFixed(6), lon: +r.lon.toFixed(6) });
    placeCb.current?.({ address: shortLabel(r.label), comuna: r.comuna ?? "" });
    setResults(null); setNote(null);
    if (!m) return;
    if (r.bbox) m.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]], { padding: 40, maxZoom: 17, duration: 800 });
    else m.flyTo({ center: [r.lon, r.lat], zoom: 16, duration: 800 });
  };

  const onKey = (e: React.KeyboardEvent) => {
    const n = results?.length ?? 0;
    if (e.key === "ArrowDown" && n) { e.preventDefault(); setActive((a) => (a + 1) % n); }
    else if (e.key === "ArrowUp" && n) { e.preventDefault(); setActive((a) => (a <= 0 ? n - 1 : a - 1)); }
    else if (e.key === "Escape" && n) { e.stopPropagation(); setResults(null); }
    else if (e.key === "Enter") { e.preventDefault(); if (results && active >= 0) pick(results[active]); else void search(); }
  };

  return (
    <div>
      <div className="relative h-72 w-full overflow-hidden border border-line-strong bg-surface-sunken" aria-label="Mapa para elegir la ubicación">
        <div ref={box} style={{ position: "absolute", inset: 0 }} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-ink-muted">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 border-2 border-accent bg-surface" />Zona con red simulable</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-3 w-4 bg-ink opacity-45" />Sin red: se usará plantilla (supuesto)</span>
        {cov?.features.length ? <button type="button" onClick={showZones} className="ml-auto border border-line-strong px-2 py-0.5 text-ink hover:bg-surface-hover">Ver zonas soportadas</button> : null}
      </div>
      <div className="mt-2">
        <label htmlFor="lp-search" className="label text-[0.8125rem] font-semibold">Busca una dirección o ciudad de Chile</label>
        <div className="mt-1 flex gap-2">
          <input id="lp-search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} role="combobox" aria-expanded={!!results?.length} aria-controls="lp-list" aria-autocomplete="list" aria-activedescendant={active >= 0 ? `lp-opt-${active}` : undefined} autoComplete="off" placeholder="p. ej.: Av. Andrés Bello 2425, Providencia" className="field min-w-0 flex-1 px-2 py-1.5" />
          <button type="button" onClick={() => void search()} disabled={busy} className="border border-accent bg-accent px-3 py-1.5 text-[0.8125rem] font-semibold text-accent-ink disabled:opacity-60">{busy ? "Buscando…" : "Buscar"}</button>
        </div>
        {results && results.length > 0 && (
          <ul id="lp-list" role="listbox" aria-label="Resultados de la búsqueda" className="mt-1 max-h-44 overflow-auto border border-line-strong bg-surface-elevated">
            {results.map((r, i) => (
              <li key={`${r.lat},${r.lon},${i}`} id={`lp-opt-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)} onMouseEnter={() => setActive(i)} className={`cursor-pointer px-2 py-1.5 text-[0.8125rem] ${i === active ? "bg-accent-soft text-ink" : "text-ink-muted"}`}>
                <span className="font-semibold text-ink">{shortLabel(r.label)}</span>
                {(r.comuna || r.region) && <span className="block text-[0.75rem] text-ink-subtle">{[r.comuna, r.region].filter(Boolean).join(" · ")}</span>}
              </li>
            ))}
          </ul>
        )}
        <p role="status" aria-live="polite" className="mt-1 min-h-4 text-[0.75rem] text-ink-subtle">{note}</p>
      </div>
    </div>
  );
}
