import { useCallback, useEffect, useRef, useState } from "react";
import type { AreaMeta } from "../../domain/types";
import { ApiError, api } from "../../infrastructure/api/client";
import { LoadingBar, Spinner } from "../ui/Loading";

type Pt = { lat: number; lon: number };
export type AreaTipo = import("../../application/projectTypes").BaseTipo;
export type Tamano = "inmediato" | "recomendado" | "amplio";
const PREVIEW_R = 600; // solo marca el punto mientras el sistema decide el tamaño real
export const TAMANOS: { v: Tamano; label: string }[] = [{ v: "inmediato", label: "Solo el entorno inmediato" }, { v: "recomendado", label: "Entorno recomendado" }, { v: "amplio", label: "Sector amplio" }];
const STAGES = ["Descargando calles, semáforos y paraderos de OpenStreetMap…", "Armando la red simulable y capas del mapa…"];
const STAGE_MS = 7000;
const DEBOUNCE_MS = 700;

const metersBetween = (a: Pt, lon: number, lat: number) => {
  const k = 111_320, dy = (lat - a.lat) * k, dx = (lon - a.lon) * k * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
};
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("es-CL", { day: "numeric", month: "long", year: "numeric" });
};
const n = (v: number) => v.toLocaleString("es-CL");
export const statsText = (a: AreaMeta) => `Incluye ${n(a.stats.intersections)} cruces y ${n(a.stats.signals)} semáforos alrededor`;

type Build = { phase: "idle" | "building" | "error"; stage: number; msg: string; kind?: "cancel" | "unavailable" | "error" };
type Done = { area: AreaMeta; cacheHit: boolean } | null;

const explain = (e: unknown): { msg: string; unavailable?: boolean } => {
  if (e instanceof ApiError) {
    if (e.status === 429) return { msg: `Ya se está preparando otra zona${e.retryAfter ? `. Reintenta en unos ${e.retryAfter} s` : ". Reintenta en un momento"}.` };
    if (e.status === 422) {
      if (/dentro de Chile|fuera de Chile/i.test(e.message)) {
        return { msg: "Ese punto está fuera de Chile. Mueve el marcador dentro del territorio chileno." };
      }
      return { msg: "El punto está dentro de Chile, pero no tiene calles mapeadas en OpenStreetMap en este radio (zona rural o desértica). Mueve el marcador sobre una calle o avenida, o sigue con una red de plantilla." };
    }
    if (e.status === 502) return { msg: "OpenStreetMap (Overpass) no responde ahora. Reintenta en unos minutos o sigue con una red de plantilla." };
    if (e.status === 404 || e.status === 405 || e.status === 0) return { msg: "Preparar zonas aún no está disponible en el servidor. Puedes seguir con una red de plantilla (supuesto).", unavailable: true };
  }
  return { msg: "No se pudo preparar la zona. Reintenta o sigue con una red de plantilla (supuesto)." };
};

/** Zonas bajo demanda: se preparan solas al elegir punto, con tamaño según el tipo de lugar. */
export function useAreaZone(pt: Pt | null, tipo: AreaTipo, address: string, descripcion = "") {
  const [areas, setAreas] = useState<AreaMeta[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [tamano, setTamanoState] = useState<Tamano>("recomendado");
  const [build, setBuild] = useState<Build>({ phase: "idle", stage: 0, msg: "" });
  const [done, setDone] = useState<Done>(null);
  const [skip, setSkip] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const timer = useRef(0);
  const debounce = useRef(0);
  const force = useRef(false);
  const addr = useRef(address); addr.current = address;
  const desc = useRef(descripcion); desc.current = descripcion;

  useEffect(() => {
    let live = true;
    api.listAreas().then((a) => { if (live) setAreas(a); }).catch((e) => { if (live && explain(e).unavailable) setUnavailable(true); });
    return () => { live = false; ctl.current?.abort(); window.clearInterval(timer.current); window.clearTimeout(debounce.current); };
  }, []);

  // mismo criterio que la caché del backend: centro a menos de medio radio y zona vigente
  const match = pt ? areas.filter((a) => !a.stale && metersBetween(pt, a.center[0], a.center[1]) < a.radius_m / 2).sort((a, b) => metersBetween(pt, a.center[0], a.center[1]) - metersBetween(pt, b.center[0], b.center[1]))[0] ?? null : null;
  const matchRef = useRef(match); matchRef.current = match;
  const upsert = (a: AreaMeta) => setAreas((x) => [...x.filter((y) => y.id !== a.id), a]);
  const stop = () => window.clearInterval(timer.current);

  const prepare = useCallback(async () => {
    if (!pt) return;
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c;
    setDone(null); setSkip(false); setBuild({ phase: "building", stage: 0, msg: "" });
    stop(); const t0 = Date.now();
    timer.current = window.setInterval(() => setBuild((b) => (b.phase === "building" ? { ...b, stage: Math.min(STAGES.length - 1, Math.floor((Date.now() - t0) / STAGE_MS)) } : b)), 1000);
    const name = addr.current.trim();
    try {
      const r = await api.buildArea({ lat: pt.lat, lon: pt.lon, tipo, tamano, ...(desc.current ? { descripcion_proyecto: desc.current } : {}), ...(name ? { name } : {}) }, c.signal);
      stop(); force.current = false; upsert(r.area); setDone({ area: r.area, cacheHit: !!r.cache_hit }); setBuild({ phase: "idle", stage: 0, msg: "" });
    } catch (e) {
      if (c.signal.aborted) return; // el intervalo ya pertenece al build nuevo
      stop();
      const x = explain(e);
      if (x.unavailable) setUnavailable(true);
      setBuild({ phase: "error", stage: 0, kind: x.unavailable ? "unavailable" : "error", msg: x.msg });
    }
  }, [pt, tipo, tamano]);

  // al mover el punto o cambiar tipo/tamaño: se descarta lo anterior y se prepara sola (con pausa para no saturar)
  useEffect(() => {
    ctl.current?.abort(); stop(); window.clearTimeout(debounce.current);
    setBuild({ phase: "idle", stage: 0, msg: "" }); setSkip(false);
    if (!pt || unavailable) return;
    if (matchRef.current && !force.current) return;
    debounce.current = window.setTimeout(() => void prepare(), DEBOUNCE_MS);
    return () => window.clearTimeout(debounce.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pt?.lat, pt?.lon, tipo, tamano, unavailable]);
  useEffect(() => { if (!pt) setDone(null); }, [pt]);

  const setTamano = (t: Tamano) => { if (t !== tamano) { force.current = true; setTamanoState(t); } };
  const cancel = () => { ctl.current?.abort(); stop(); force.current = false; setBuild({ phase: "error", stage: 0, kind: "cancel", msg: "Dejaste de esperar. El servidor puede terminar la zona igual: búscala de nuevo en un momento." }); };

  const refresh = async (a: AreaMeta) => {
    const c = new AbortController(); ctl.current = c;
    setRefreshing(true);
    try { upsert(await api.refreshArea(a.id, c.signal)); setBuild({ phase: "idle", stage: 0, msg: "" }); }
    catch (e) { if (!c.signal.aborted) setBuild({ phase: "error", stage: 0, kind: "error", msg: explain(e).msg.replace("Preparar zonas", "Actualizar zonas") }); }
    finally { setRefreshing(false); }
  };

    const zone = pt ? (match ? { lat: match.center[1], lon: match.center[0], r: match.radius_m } : { lat: pt.lat, lon: pt.lon, r: PREVIEW_R }) : null;
  return { areas, unavailable, tamano, setTamano, build, done, match, chosen: skip ? null : match, prepare, cancel, refresh, refreshing, skip, setSkip, zone };
}
export type AreaZone = ReturnType<typeof useAreaZone>;

/** Panel de zona del paso de ubicación: estado automático, tamaño opcional y avisos. */
export function AreaPanel({ z, pt, address, onAddress }: { z: AreaZone; pt: Pt | null; address: string; onAddress: (v: string) => void }) {
  const { match, build, done } = z;
  const hint = "La red de una zona nueva se arma automáticamente desde OpenStreetMap: capacidades y demanda son supuestos que puedes revisar.";
  return (
    <div>
      {!pt ? (
        <p className="mt-3 border-l-2 border-line-strong px-2 py-1.5 text-[0.8125rem] text-ink-muted">Aún no eliges un punto. Busca arriba en el mapa o haz clic en cualquier lugar de Chile.</p>
      ) : (
        <>
          <div className="mt-3">
            <label htmlFor="np-addr" className="label block text-[0.8125rem] font-semibold">Dirección o nombre del lugar</label>
            <input id="np-addr" value={address} onChange={(e) => onAddress(e.target.value)} placeholder="p. ej.: Av. Andrés Bello 2425, Providencia" className="field mt-1 w-full px-2 py-1.5" />
            <p className="mt-0.5 text-[0.75rem] text-ink-subtle">Punto: {pt.lat.toFixed(5)}, {pt.lon.toFixed(5)}. Puedes arrastrar el marcador.</p>
          </div>

          {build.phase === "building" && (
            <div role="status" aria-live="polite" className="loading-rail mt-3 border-l-2 border-l-accent px-3 py-2.5 text-[0.8125rem]">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 font-semibold text-ink"><Spinner className="text-accent" />Preparando la zona… {STAGES[build.stage]}</p>
                <span className="num shrink-0 text-[0.75rem] font-semibold text-accent">{build.stage + 1}/{STAGES.length} · {build.stage === 0 ? "45" : "85"} %</span>
              </div>
              <LoadingBar value={build.stage === 0 ? 45 : 85} label="Preparando zona OSM" className="my-2" />
              <ol className="mt-1 text-ink-subtle">{STAGES.map((s, i) => <li key={s} className={i <= build.stage ? "text-ink-muted" : ""}>{i < build.stage ? "✓" : i === build.stage ? "…" : "·"} {s.replace("…", "")}</li>)}</ol>
              <p className="mt-1 text-ink-subtle">Puede tardar entre 5 y 30 segundos.</p>
              <button type="button" className="btn btn-ghost btn-sm mt-1" onClick={z.cancel}>Cancelar espera</button>
            </div>
          )}

          {build.phase === "idle" && !match && !z.unavailable && <p role="status" className="mt-3 text-[0.8125rem] text-ink-muted">La zona se prepara sola cuando dejas de mover el punto.</p>}

          {match && build.phase !== "building" && (
            <div className="mt-3 border-l-2 border-positive bg-positive-soft px-2.5 py-2 text-[0.8125rem] text-ink">
              <p className="font-semibold">Zona lista · preparada el {fmtDate(match.fetched_at)}</p>
              <p className="mt-0.5 text-ink-muted">{match.name}. {statsText(match)}; {n(match.stats.links)} calles y {n(match.stats.stops)} paraderos.</p>
              {match.advice?.rationale && <p className="mt-1 text-ink-muted">{match.advice.rationale}</p>}
              {match.adapted_reason && <p className="mt-1 text-ink-muted">{match.adapted_reason}.</p>}
              <p className="mt-0.5 text-[0.75rem] text-ink-subtle">Radio de la zona: ~{n(match.radius_m)} m.</p>
              {done && <p className="mt-1">{done.cacheHit ? "Ya estaba preparada por otra persona: se reutiliza." : "Zona nueva preparada ahora y guardada para todos."}</p>}
              {match.stale && <p className="mt-1 border-l-2 border-warning bg-warning-soft px-2 py-1">Datos de hace más de 30 días. Conviene actualizar la zona.</p>}
              <p className="mt-1 text-[0.75rem] text-ink-muted">Al crear el proyecto podrás ver las capas OSM/paraderos en el mapa y ajustar pistas, semáforos o demanda manualmente.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {z.chosen && <span className="inline-flex items-center border border-positive px-2 py-1 font-semibold">Se usará esta zona ✓</span>}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void z.refresh(match)} disabled={z.refreshing} aria-busy={z.refreshing}>{z.refreshing ? "Actualizando…" : "Actualizar zona"}</button>
              </div>
            </div>
          )}

          {build.phase === "error" && (
            <div role="alert" className="mt-3 border-l-2 border-negative bg-negative-soft px-2.5 py-2 text-[0.8125rem] text-ink">
              <p>{build.msg}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {build.kind !== "unavailable" && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void z.prepare()}>Reintentar</button>}
                {!z.skip && <button type="button" className="btn btn-ghost btn-sm" onClick={() => z.setSkip(true)}>Seguir con red de plantilla</button>}
              </div>
            </div>
          )}
          {z.skip && <p className="mt-2 text-[0.8125rem] text-ink-muted">Se usará una red de plantilla (supuesto), no la red real del lugar.</p>}
          {z.unavailable && build.phase === "idle" && !match && <p className="mt-3 text-[0.8125rem] text-ink-muted">Preparar zonas aún no está disponible en el servidor: se usará la red simulable más cercana o una plantilla (supuesto).</p>}

          {!z.unavailable && (
            <details className="mt-3 border border-line">
              <summary className="label cursor-pointer px-2 py-1.5 text-[0.8125rem] font-semibold">Ajustar tamaño de la zona</summary>
              <fieldset className="px-2 pb-2">
                <legend className="sr-only">Tamaño de la zona</legend>
                {TAMANOS.map((t) => (
                  <label key={t.v} className="flex cursor-pointer items-center gap-2 py-1 text-[0.8125rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
                    <input type="radio" name="np-tamano" checked={z.tamano === t.v} onChange={() => z.setTamano(t.v)} />
                    <span className={z.tamano === t.v ? "font-semibold text-ink" : "text-ink-muted"}>{t.label}{t.v === "recomendado" && " (recomendado)"}</span>
                    {z.zone && <span className="ml-auto text-[0.6875rem] text-ink-subtle">{z.tamano === t.v && z.match ? `~${n(z.zone.r)} m` : ""}</span>}
                  </label>
                ))}
              </fieldset>
            </details>
          )}
        </>
      )}

      <p className="mt-4 border-t border-line pt-2 text-[0.75rem] text-ink-subtle">{hint}</p>
    </div>
  );
}
