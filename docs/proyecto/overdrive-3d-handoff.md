# Workspace Overdrive 3D — Handoff & Estado Actual

**Fecha:** 2026-12-06
**Rama actual:** `main` (commit `e81dd82`, local sin pushear a `origin/main`)
**Swarm:** todos los workers cerrados (`killed: true`). Regla activa del usuario: tope **Hydrogen Medium** en Swarm.

**Recuperación de sesión:** conversación Antigravity `260a11c2-b4e5-43ad-883d-74c31ffc7166`, terminada por cuota agotada el 6 de diciembre de 2026. Este archivo fue escrito antes del error. Las cifras de pruebas de abajo son resultados históricos reportados por esa sesión, no pruebas ejecutadas durante la recuperación. La referencia local `origin/main` estaba 56 commits detrás al revisar; no se hizo fetch, por lo que no se conoce el estado remoto actual.

**Preferencias registradas en esa sesión:** respuestas breves en español; no hacer push salvo solicitud; preservar los cambios previos sin confirmar. El límite Hydrogen Medium corresponde específicamente a Swarm de Antigravity.

---

## 1. Estado Git y archivos previos sin commitear (NO tocar)

Los cambios previos en `backend/`, `cases/cache/`, `docs/decisiones/variables-por-tipo.md`, `frontend/src/application/optionUse*`, `frontend/src/domain/types.ts` y `frontend/src/presentation/workspace/DetailTab.tsx` están **intactos** en el working tree (no se han stageado ni revertido).

Commits integrados en `main`:
- `7bfd628` — Step 1: Astra low-poly cars, atlas vehicular, blob shadows iniciales, streaming dinámico por viewport y respaldo multi-fuente.
- `9958889` — Step 2: Estética Astra, tráfico vivo SimCity, 4 tiers LoD, relleno procedural, caché Base↔Propuesta y optimizaciones de rendering.
- `031296b` — `perf(city3d)`: reemplaza morph de escala Y entre LoDs por cross-fade de opacidad (edificios y modelos 3D 100% opacos en reposo).
- `e81dd82` — `feat(city3d)`: tolerancia LoD ponderada por tamaño en pantalla (`buildingScreenSizeFactor`) y unión de bloques lejanos preservando calles (`mergeNearbyFarBuildings`).

---

## 2. Todo lo implementado (Step 1 + Step 2 + Perf + LoDs)

### Estética Astra, edificios opacos y overlays 3D
- `frontend/src/presentation/map/palette.ts`: `ASTRA_PALETTE` (piedra mineral, vidrio, parque, asfalto, sol `#FFE2BD`, cielo/niebla).
- `frontend/src/presentation/map/city3d/atmosphere.ts`: `applyAstraAtmosphere(map, enabled)` (`setLight` + `setSky` MapLibre 6).
- `frontend/src/presentation/map/city3d/extrusion.ts`:
  - `fill-extrusion-color` plano por cara + `fill-extrusion-vertical-gradient: true` + `fill-extrusion-opacity: 1` (cero alpha overdraw).
  - Fuente dual `city-buildings` (estática, solo se sube cuando cambia `settledDirty`) + `city-buildings-anim` (tope 120 animados simultáneos).
  - `city-buildings-3d-anim` usa `animator.lodFadeOpacity()` durante transiciones LoD.
  - `city-buildings-ao-halo` y `city-buildings-blob-shadow` activos en Tiers 0–2 (`filter: ["<", ["coalesce", ["get", "lod_tier"], 0], 3]`) con atenuación por LoD y zoom.
- `frontend/src/presentation/map/ScenarioMap.tsx`:
  - Overlays 3D transparentes: `city-road-asphalt` (20% opacidad), `city-road-edges` (`line-gap-width` 1:1 realista), `links` fino en 3D, `links-queue` al 26%.
  - `ResizeObserver` debounced a 240 ms tras sweep de sidebar (cero parpadeo negro).
  - Sin `setInterval` ocioso en `links-alert` cuando no hay derrame (`hasSpill`).

### Modelos 3D, tráfico vivo SimCity, LoDs y sombras blob
- `frontend/src/presentation/map/city3d/models.ts`: turismo Astra (`<= 200` tris), `brakeGlowGeometry`, `signalLampGeometry`, y proxies LoD opacos (`carLodGeometry`, `busLodGeometry`, `treeLodGeometry`, `signalLodGeometry`, `shelterLodGeometry`, `externalQueueLodGeometry`).
- `frontend/src/presentation/map/city3d/textures.ts`: atlas vehicular 128×128, fachadas deterministas y textura blob shadow cuadrada con bordes blurreados (SDF).
- `frontend/src/presentation/map/city3d/placement.ts`: `MAX_BUSES = 180`, `splitMovingVehicles`, `signalPhase` (ciclo 24 s).
- `frontend/src/presentation/map/city3d/threeLayer.ts`:
  - `staticShadows` (`StaticDrawUsage`, subido solo en `setStatic`) + `dynamicShadows` (`DynamicDrawUsage` con tiras de cola batcheadas y clusters `12×12 m` de árboles).
  - Tope `1200` árboles activos por mapa, interpolación zero-GC (`lerpInto`), atenuación de opacidad por zoom y corte en `z < 13.5`.
  - Cross-fade de opacidad 220 ms entre LoD-0 y LoD-1 (`scale = 1` fijo), materiales `transparent: false, opacity: 1` en reposo.
- `frontend/src/presentation/map/city3d/controller.ts`: caché estática compartida Base↔Propuesta (`staticPlacementCache`) y cuantización de zoom (`0.5`) + centro (`toFixed(3)`).

### Streaming geodata, LoDs por tamaño y unión de bloques
- `frontend/src/application/osm/osmSession.ts` + `useOsmCity.ts` + `ComparisonMap.tsx`:
  - Streaming horizontal independiente del zoom (`BUILDING_STREAM_RADIUS_M = 1800`, `MAX_VIEWPORT_TILES = 48`, `MAX_ACTIVE_TILES = 72`), seeding síncrono 0 ms (`seedFromVectorTiles`) y yield cooperativo `setTimeout(r, 0)`.
- `frontend/src/infrastructure/osm/vectorTileFallback.ts` + `proceduralBlocks.ts` + `tileLoader.ts`:
  - `SpatialCentroidIndex` `O(N)` (0.00012°), concurrencia 4 en `tileLoader`, relleno procedural `supuesto` en chunks dispersos (`inferred_blocks`).
- `frontend/src/presentation/map/city3d/buildingLod.ts`:
  - `buildingScreenSizeFactor`: `clamp(sizeM / 18, 0.75, 4.0)`.
  - `mergeNearbyFarBuildings`: une bloques contiguos (`gap <= 7.5 m`, misma banda de altura, span `<= 65 m`) con altura promedio ponderada por área, preservando calles.
  - `BuildingLifecycleAnimator`: fases `entering`, `exiting`, `lodFade`, `settled` + `splitFeatureCollections()`.

---

## 3. Verificaciones ejecutadas (última corrida tras `e81dd82`)

- **Frontend (`cd frontend && npm run typecheck && npm run test && npm run build`)**: **PASS** (`tsc --noEmit` 0 errores, **47 archivos / 305 tests Vitest**, Vite build `452 ms` / `470 ms`).
- **Smoke browser (`node scripts/smoke_browser.mjs`)**: **PASS** (exit 0, 0 `pageerror`, 0 `console.error` tras `9958889`).
- **Backend (`cd backend && uv run pytest`)**: **382 passed** en Step 2 (sin cambios en backend posteriores).

---

## 4. Ajuste posterior recuperado

El ajuste siguiente se implementó y verificó con 305 pruebas del frontend, typecheck y build el 6 de diciembre de 2026. Queda por revisar visualmente y medir su rendimiento en un navegador real.

Aplicar en **4 archivos** (sin tocar nada más):
1. `frontend/src/presentation/map/city3d/buildingLod.ts`:
   - Subir `LOD_HORIZON_M` de `2300` a `3200`.
   - Subir tolerancia en `buildingScreenSizeFactor` a `Math.min(6.0, Math.max(0.7, sizeM / 15))`.
   - Hacer `mergeNearbyFarBuildings` más agresivo por tier: Tier 2 (`gap <= 8.5 m`, `maxSpan <= 95 m`) y Tier 3 (`gap <= 13 m`, `maxSpan <= 140 m`).
2. `frontend/src/application/osm/osmSession.ts`:
   - Subir `BUILDING_STREAM_RADIUS_M = 2400`, `MAX_VIEWPORT_TILES = 56`, `MAX_ACTIVE_TILES = 84`.
3. `frontend/src/presentation/map/city3d/buildingLod.test.ts` y `frontend/src/application/osm/osmSession.test.ts`:
   - Actualizar constantes/distancias y verificar `cd frontend && npm run typecheck && npm run test && npm run build`, luego commitear en `main`.

El ajuste conserva el promedio de altura ponderado por área y la separación por bandas de altura. Sus efectos de rendimiento aún no han sido medidos.

## 5. Referencias y continuidad

- [Traspaso anterior del proyecto](traspaso-agy.md), [backlog](product-backlog.md) y [alcance](../decisiones/alcance.md): contexto y pendientes generales; este documento se concentra en la última sesión 3D.
- Los cambios ajenos al 3D siguen sin confirmar, incluidos `backend/src/digital_twin/domain/demand_ops.py` y `backend/tests/test_stagger_lever.py` sin seguimiento. Consultar `git status --short` antes de trabajar; no asumir que esos cambios están validados por las pruebas históricas.
- Consulta técnica complementaria en web y Croma: el [ejemplo oficial de MapLibre de edificios 3D](https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/) ilustra extrusiones; una [discusión de MapLibre](https://github.com/maplibre/maplibre-gl-js/discussions/2001) aborda la cantidad de edificios renderizados. Son referencias generales, no evidencia de rendimiento de Remus.
