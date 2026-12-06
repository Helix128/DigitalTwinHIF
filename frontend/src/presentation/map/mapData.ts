import type { ComparisonResult } from "../../domain/types";
export type { MapFrame } from "./flow/model";

/** Fallback offline (sin teselas): papel liso de la lámina; los tramos y capas propias se dibujan igual. */
export const LOCAL_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "bg", type: "background" as const, paint: { "background-color": "#eceff2" } }],
};
/** Fondo con calles reales (OpenFreeMap Positron, datos OSM). Si `style.load` no llega, ScenarioMap cae a LOCAL_STYLE. */
export const REMOTE_STYLE: string =
  import.meta.env.VITE_MAPLIBRE_STYLE_URL || "https://tiles.openfreemap.org/styles/positron";

export function spilloverLinkIds(c: ComparisonResult | null): Set<string> {
  return new Set(c ? c.spillover_alerts.map((a) => a.link_id) : []);
}
// Los GeoJSON por instante los construye FlowModel (./flow/model.ts): interpolación, filas y partículas.
