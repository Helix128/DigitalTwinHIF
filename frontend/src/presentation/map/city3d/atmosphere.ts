import type { Map as MlMap } from "maplibre-gl";
import { ASTRA_PALETTE } from "../palette";

type SkyCapableMap = MlMap & { setSky?: (sky: unknown) => void };

/** Aplica o restaura iluminación solar cálida y atmósfera cielo/niebla de MapLibre 6 para el modo 3D Astra. */
export function applyAstraAtmosphere(map: MlMap, enabled: boolean): void {
  const skyMap = map as unknown as SkyCapableMap;
  if (enabled) {
    try {
      map.setLight?.({
        anchor: "viewport",
        color: ASTRA_PALETTE.sun,
        intensity: 0.52,
        position: [1.15, 225, 38],
      });
    } catch {
      // Estilo aún no listo o mapa mock sin setLight.
    }
    try {
      skyMap.setSky?.({
        "sky-color": ASTRA_PALETTE.sky,
        "sky-horizon-blend": 0.45,
        "horizon-color": ASTRA_PALETTE.horizon,
        "horizon-fog-blend": 0.65,
        "fog-color": ASTRA_PALETTE.fog,
        "fog-ground-blend": 0.45,
      });
    } catch {
      // MapLibre sin soporte setSky o estilo sin terreno/cielo.
    }
    return;
  }

  try {
    map.setLight?.({
      anchor: "viewport",
      color: "#ffffff",
      intensity: 0.15,
      position: [1.15, 210, 30],
    });
  } catch {
    // Estilo aún no listo o mapa destruido.
  }
  try {
    skyMap.setSky?.(undefined);
  } catch {
    // MapLibre sin soporte setSky.
  }
}
