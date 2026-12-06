import { createContext, createElement, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection } from "geojson";
import type { Network } from "../../domain/types";
import { featuresFromGeoJson } from "../../domain/osm";
import type { GeodataSourceId, OsmSource, VectorTileQueryLike } from "./ports";
import { CityAccumulator, EMPTY_SCENE, type CityScene } from "./osmCity";
import {
  IDLE_PROGRESS,
  OsmCitySession,
  type OsmPhase,
  type OsmProgress,
  type OsmViewport,
} from "./osmSession";

export type { OsmPhase, OsmProgress, OsmViewport };

const Ctx = createContext<OsmSource | null>(null);
/** Inyección del puerto OSM: se compone en main.tsx con la implementación de infrastructure. */
export function OsmProvider({ source, children }: { source: OsmSource | null; children: ReactNode }) {
  return createElement(Ctx.Provider, { value: source }, children);
}

export const GEODATA_SOURCE_LABELS: Record<GeodataSourceId, string> = {
  overpass: "OSM (Overpass)",
  vector_tiles: "teselas vectoriales",
  chile_open_data: "datos públicos Chile",
  inferred_blocks: "bloques inferidos (supuesto)",
  case_layer: "capa del caso",
};

/** Texto de progreso REAL (cifras de lotes recibidos y fuentes activas, nada temporizado). */
export function progressLabel(p: OsmProgress): string {
  if (p.phase === "idle") return "";
  const roadsTxt = p.vectorRoads && p.vectorRoads > 0 ? ` · ${p.vectorRoads.toLocaleString("es-CL")} vías` : "";
  const counts = `${p.buildings.toLocaleString("es-CL")} edificios · ${p.trees.toLocaleString("es-CL")} árboles${roadsTxt}`;
  const active = p.sources ?? [];

  if (p.phase === "fallback") {
    const nonCase = active.filter((s) => s !== "case_layer");
    if (nonCase.length > 0) {
      const names = active.map((s) => GEODATA_SOURCE_LABELS[s] ?? s).join(" + ");
      return `Respaldo (${names}): ${counts}`;
    }
    return `OSM sin red: edificios de la capa del caso (${p.buildings.toLocaleString("es-CL")})`;
  }
  if (p.phase === "unavailable") return "OSM no disponible: vista 2D";

  const extra = active.filter((s) => s !== "overpass").map((s) => GEODATA_SOURCE_LABELS[s] ?? s);
  const suffix = extra.length > 0 ? ` · + ${extra.join(" + ")}` : "";
  return `OSM: ${p.done}/${p.total} teselas${p.failed ? ` (${p.failed} sin datos)` : ""} · ${counts}${p.cached ? ` · ${p.cached} de caché` : ""}${suffix}`;
}

export interface UseOsmCityOptions {
  network: Network;
  enabled: boolean;
  fallbackBuildings?: FeatureCollection | null;
  viewport?: OsmViewport | null;
  getVectorMap?: () => VectorTileQueryLike | null | undefined;
}

/**
 * Descarga OSM en streaming solo si `enabled` (vista 2.5D).
 * - Si `viewport` se provee (`zoom >= 13.5`), transmite dinámicamente las teselas faltantes y desaloja
 *   las teselas fuera de la zona + 1 anillo de histéresis (tope 48 teselas).
 * - Si `viewport` es nulo/omitido, siembra con `tilesForNetwork(network)`.
 * - Si Overpass devuelve pocos edificios (< 8) o falla, activa fuentes de respaldo (teselas vectoriales
 *   y datos públicos de Chile) y, como último respaldo, `fallbackBuildings`.
 */
export function useOsmCity(opts: UseOsmCityOptions): { scene: CityScene; progress: OsmProgress } {
  const source = useContext(Ctx);
  const { network, enabled, fallbackBuildings, viewport, getVectorMap } = opts;
  const vectorMapRef = useRef(getVectorMap);
  vectorMapRef.current = getVectorMap;

  const [scene, setScene] = useState<CityScene>(EMPTY_SCENE);
  const [progress, setProgress] = useState<OsmProgress>(IDLE_PROGRESS);
  const sessionRef = useRef<OsmCitySession | null>(null);

  useEffect(() => {
    const session = new OsmCitySession(
      source,
      (nextScene, nextProgress) => {
        setScene(nextScene);
        setProgress(nextProgress);
      },
      () => vectorMapRef.current?.(),
    );
    sessionRef.current = session;
    session.reset(true);
    if (enabled && viewport == null) {
      void session.loadStatic(network);
    }
    return () => {
      session.dispose();
      if (sessionRef.current === session) sessionRef.current = null;
    };
    // `network` por id: una red nueva del mismo caso (tras simular) no reinicia la descarga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id, enabled, source]);

  const vpKey = viewport
    ? viewport.bbox.map((n) => (Number.isFinite(n) ? n.toFixed(4) : "nan")).join(",")
    : "";

  useEffect(() => {
    if (!enabled || viewport == null) return;
    void sessionRef.current?.updateViewport(viewport);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id, enabled, source, vpKey]);

  const fallback = useMemo<CityScene | null>(() => {
    if (progress.phase !== "unavailable" || !fallbackBuildings) return null;
    const acc = new CityAccumulator();
    acc.add(featuresFromGeoJson(fallbackBuildings as never));
    return acc.counts.buildings > 0 ? acc.scene() : null;
  }, [progress.phase, fallbackBuildings]);

  if (fallback) {
    return {
      scene: fallback,
      progress: {
        ...progress,
        phase: "fallback",
        buildings: fallback.counts.buildings,
        trees: 0,
        signals: 0,
        sources: ["case_layer"],
        vectorRoads: 0,
      },
    };
  }
  return { scene, progress };
}
