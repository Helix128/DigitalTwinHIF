import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection } from "geojson";
import type { Network } from "../../domain/types";
import { featuresFromGeoJson } from "../../domain/osm";
import type { OsmSource } from "./ports";
import { CityAccumulator, EMPTY_SCENE, tilesForNetwork, type CityScene } from "./osmCity";

const Ctx = createContext<OsmSource | null>(null);
/** Inyección del puerto OSM: se compone en main.tsx con la implementación de infrastructure. */
export function OsmProvider({ source, children }: { source: OsmSource | null; children: ReactNode }) {
  return createElement(Ctx.Provider, { value: source }, children);
}

export type OsmPhase = "idle" | "loading" | "done" | "partial" | "fallback" | "unavailable";
export interface OsmProgress {
  phase: OsmPhase; done: number; failed: number; total: number; cached: number;
  buildings: number; trees: number; signals: number; message: string;
}
const IDLE: OsmProgress = { phase: "idle", done: 0, failed: 0, total: 0, cached: 0, buildings: 0, trees: 0, signals: 0, message: "" };

/** Texto de progreso REAL (cifras de lotes recibidos, nada temporizado). */
export function progressLabel(p: OsmProgress): string {
  if (p.phase === "idle") return "";
  const counts = `${p.buildings.toLocaleString("es-CL")} edificios · ${p.trees.toLocaleString("es-CL")} árboles`;
  if (p.phase === "fallback") return `OSM sin red: edificios de la capa del caso (${p.buildings.toLocaleString("es-CL")})`;
  if (p.phase === "unavailable") return "OSM no disponible: vista 2D";
  return `OSM: ${p.done}/${p.total} teselas${p.failed ? ` (${p.failed} sin datos)` : ""} · ${counts}${p.cached ? ` · ${p.cached} de caché` : ""}`;
}

/**
 * Descarga OSM en streaming solo si `enabled` (vista 2.5D). Se cancela al cambiar de caso, al desactivar o al desmontar.
 * Si Overpass falla por completo, usa la capa de edificios del backend (`fallbackBuildings`) y lo indica.
 */
export function useOsmCity(opts: { network: Network; enabled: boolean; fallbackBuildings?: FeatureCollection | null }): { scene: CityScene; progress: OsmProgress } {
  const source = useContext(Ctx);
  const { network, enabled, fallbackBuildings } = opts;
  const [scene, setScene] = useState<CityScene>(EMPTY_SCENE);
  const [progress, setProgress] = useState<OsmProgress>(IDLE);
  const failedAll = useRef(false);

  useEffect(() => {
    failedAll.current = false;
    setScene(EMPTY_SCENE);
    if (!enabled) { setProgress(IDLE); return; }
    const tiles = tilesForNetwork(network);
    if (!source || !tiles.length) { setProgress({ ...IDLE, phase: "unavailable", message: "sin fuente OSM" }); return; }
    const ac = new AbortController();
    const acc = new CityAccumulator();
    setProgress({ ...IDLE, phase: "loading", total: tiles.length });
    const apply = (done: number, failed: number, total: number, cached: number, final?: boolean) => {
      const c = acc.counts;
      setScene(acc.scene());
      const phase: OsmPhase = !final ? "loading" : failed >= total ? "unavailable" : failed > 0 ? "partial" : "done";
      setProgress({ phase, done, failed, total, cached, buildings: c.buildings, trees: c.trees, signals: c.signals, message: "" });
    };
    source.load(tiles, (b) => { acc.add(b.features); apply(b.done, b.failed, b.total, b.cached); }, ac.signal)
      .then((r) => { if (ac.signal.aborted) return; failedAll.current = r.failed >= tiles.length; apply(r.done, r.failed, tiles.length, 0, true); })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return;
        failedAll.current = true;
        setProgress({ ...IDLE, phase: "unavailable", failed: tiles.length, total: tiles.length, message: e instanceof Error ? e.message : String(e) });
      });
    return () => ac.abort();
    // `network` por id: una red nueva del mismo caso (tras simular) no reinicia la descarga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id, enabled, source]);

  const fallback = useMemo<CityScene | null>(() => {
    if (progress.phase !== "unavailable" || !fallbackBuildings) return null;
    const acc = new CityAccumulator();
    acc.add(featuresFromGeoJson(fallbackBuildings as never));
    return acc.counts.buildings > 0 ? acc.scene() : null;
  }, [progress.phase, fallbackBuildings]);

  if (fallback) return { scene: fallback, progress: { ...progress, phase: "fallback", buildings: fallback.counts.buildings, trees: 0, signals: 0 } };
  return { scene, progress };
}
