"""Asesor por defecto del radio/centro de la zona: reglas simples, sin IA ni red."""

from __future__ import annotations

from digital_twin.application.areas import StudyAreaAdvice, StudyAreaContext, nominal_radius
from digital_twin.domain.area import MAX_RADIUS_M, MIN_RADIUS_M

DENSE_KM_PER_KM2 = 20.0
SPARSE_KM_PER_KM2 = 6.0
POI_NEAR_M = 500.0
SHIFT_FRACTION = 0.5


class HeuristicStudyAreaAdvisor:
    async def advise(self, ctx: StudyAreaContext) -> StudyAreaAdvice:
        base = nominal_radius(ctx.tipo, ctx.tamano, None)
        radius = base
        lat, lon = ctx.lat, ctx.lon
        reasons = [f"Partí de {base:.0f} m según el tipo de proyecto ({ctx.tipo or 'sin tipo'}) y el tamaño ({ctx.tamano or 'recomendado'})."]
        s = ctx.resumen_osm_preliminar
        if not s:
            return StudyAreaAdvice(
                radius_m=int(radius), center_lat=lat, center_lon=lon,
                rationale=" ".join(reasons) + " No pude revisar el entorno, así que es una estimación.",
                source="heuristica", confidence="baja",
            )
        dens = float(s.get("densidad_vias_km_km2", 0.0))
        if dens >= DENSE_KM_PER_KM2:
            radius *= 0.85
            reasons.append("Hay muchas calles cerca, así que achiqué un poco la zona.")
        elif 0 < dens <= SPARSE_KM_PER_KM2:
            radius *= 1.25
            reasons.append("Hay pocas calles cerca, así que agrandé un poco la zona.")
        near = [p for p in s.get("pois_grandes", []) if p.get("dist_m", 1e9) <= POI_NEAR_M]
        if near:
            poi = near[0]
            radius *= 1.15
            label = poi.get("name") or poi.get("kind", "un equipamiento grande")
            reasons.append(f"Cerca hay {label}; sumé margen para incluir sus accesos.")
            if ctx.tipo == "acceso":
                lat += (poi["lat"] - lat) * SHIFT_FRACTION
                lon += (poi["lon"] - lon) * SHIFT_FRACTION
                reasons.append("Moví el centro hacia ese punto porque el estudio es de un acceso.")
        radius = min(MAX_RADIUS_M, max(MIN_RADIUS_M, radius))
        return StudyAreaAdvice(
            radius_m=int(round(radius)), center_lat=lat, center_lon=lon,
            rationale=" ".join(reasons), source="heuristica", confidence="media",
        )
