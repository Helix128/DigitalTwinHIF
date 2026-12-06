---
version: 1
slug: "frontend-src-app-tsx"
primary_target: "frontend/src/App.tsx"
related_targets: []
---

# Surface: frontend app (comparador Base vs Propuesta)

Mode: Operate. Audience: analista del cliente (operador del mall / inmobiliaria) en laptop; ocasionalmente proyectado 1280×720. Task: Caso → Propuesta/Simular → Veredicto → Costo del atraso → Evidencia y brief.
Constraints: smoke_browser.mjs texts and roles; MapLibre 6 worker URL + inline absolute container; badges, balance, Mistral human confirmation, PC207, offline fallback.

## Direction contract

THESIS: The app is a surveyor's sheet (lámina de levantamiento), not a SaaS card grid. The twin maps are the drawing; everything else is the sheet's apparatus: frame, coordinate ticks, legend box, title block. Refuses the dark control-room / KPI-card dashboard default.

OWN-WORLD: Cool drafting-film white paper, graphite ink, one plan-blue for actions/selection, survey red reserved for spill/alert, sepia contour linework as the only texture. Hairline 1px rules drawn like a plotter; square-ish sheet corners (4px), pills only for provenance badges. Barlow + Barlow Semi Condensed (road-signage lineage) with tabular numerals. Sheet numbers "Lámina n" carry the real step sequence.

STORY: The analyst picks a case, simulates, and reads in the centre rail whether delay drops without moving the queue; then prices the delay (VPN range) and exports a sourced brief.

FIRST VIEWPORT: Header strip (mark, title, case select, brief export). Left ~70%: sheet frame with Base | Δ rail | Propuesta maps, live lat/lon ticks on the frame edge, legend box under, title block (caso, carga, balance, lámina actual). Right 340px sticky: vertical recorrido of 5 láminas, current one expanded with its single primary action.

FORM: Lámina de levantamiento, candidate 6 of 7; seed e4abd8c1. Raises: centre Δ rail (centre-rail reference setting); hovered tramo burns in both maps while the rest dims (transit diagram); shared tramo codes T1…Tn between table, tooltip and map (event catalog); map owns the field, apparatus stays quiet (catalog sleeve); locked numeric type steps (bitmap specimen). Signature interaction: tramo gemelo hover across both maps and the queue table; frame ticks re-solve on pan/zoom. Pre-rendered Three.js relief SVG (generic, seeded, not case-specific) for empty states.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
