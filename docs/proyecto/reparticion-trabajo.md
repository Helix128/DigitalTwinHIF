# Repartición de trabajo · Track 02 (Costanera Center)

**Corte vigente:** [Alcance](../decisiones/alcance.md) · [Acta de requisitos](acta-requisitos.md) · [Guía de optimizador](../diseno/optimizador-semaforico.md) · [Guion 4:00](guion-demo.md).

---

## 1. Base ya completada en `main` (`815a0f5`, `45 passed`)

- **Motor vial + Clean Architecture (`backend/`):** simulación discreta con almacenamiento finito, *spillback* aguas arriba, espera exterior, `horas-persona`, conservación exacta `completados + pendientes == solicitados` y tests de fronteras AST (`test_architecture_boundaries.py`).
- **3 escenarios versionados (`cases/`):** `costanera_nueva_tajamar` (principal), `costanera_holanda_hospital` (secundario + REM-20 observado) y `el_cortijo_patagonica` (opcional auspiciador Patagónica).
- **Capas reales descargadas (`cases/layers/`, `cases/cache/`):** OSM (`285` vías + `747` edificios Costanera; `273` vías El Cortijo), INE Censo 2024 (`115` manzanas, `12.098` pers. / `7.784` viv.), Croma Red Movilidad (`405`, `405c`, `445c`, `C03`, `C33c` + `PC207` + Ley 20.958 + Contraloría + CMF).
- **Capa IA y B2B:** `POST /api/croma/enrich` (con fallback a caché), `POST /api/ai/draft-proposal` (alias `/api/mistral/draft-proposal`; texto Inkling 2 Mini, Mistral solo OCR PDF + confirmación humana, más adaptador `inkling-2-mini`), `POST /api/finance/vpn` (rango B2B por atraso/rediseño).
- **Frontend (`frontend/`):** React + Vite + TS + MapLibre GL (capas reales, Lado a lado / Alternar, fallback offline) + Recharts + Executive Brief descargable (`.html`/`.md`).
- **Documentación y verificación:** [ficha-terreno.md](ficha-terreno.md), [guion-demo.md](guion-demo.md), [qa-jurado.md](qa-jurado.md), [checklist-entrega.md](checklist-entrega.md) y `./scripts/verify_e2e.sh`.

---

## 2. Tareas pendientes en paralelo (cero conflictos)

Cada integrante trabaja en **su propia rama y archivos exclusivos** para avanzar en paralelo sin bloquear a los demás:

| Persona | Rama sugerida | Propiedad exclusiva | Tareas paralelas de cierre | Criterio de salida |
|---|---|---|---|---|
| **Rodolfo Enrique Hidalgo Memmel** *(Industrial & Product Design)* | `feat/optimizador-rodolfo` | `backend/src/digital_twin/infrastructure/optimization/` · `backend/tests/test_optimizer.py` | 1. **Optimizador semafórico sin traslado de colas:** implementar siguiendo [optimizador-semaforico.md](../diseno/optimizador-semaforico.md) (búsqueda directa o SciPy HiGHS + validación en `DiscreteQueueTrafficSimulator`, devolviendo `feasible=False` si carga alta es infactible).<br>2. **Auditoría UX/UI proyector (`1280×720`):** levantar `http://localhost:5173`, probar los 3 casos + capas + Executive Brief y listar mejoras visuales puntuales.<br>3. **Narrativa de resultados:** validar supuestos de demanda/VPN y cronometrar sus bloques del guion (`1:15–2:00` y `2:45–3:25`). | `uv run pytest -v` en verde (incl. `test_architecture_boundaries.py` y `test_optimizer.py`) + lista UX + bloques cronometrados. |
| **Juan Ignacio Rodríguez Niño** *(Evidencia, Viabilidad & Repro)* | `docs/viabilidad-juani` | `docs/proyecto/ficha-terreno.md` · `docs/proyecto/qa-jurado.md` | 1. **Prueba desde checkout limpio (R9):** clonar/pull en su máquina, `cp .env.example .env`, correr `./scripts/verify_e2e.sh` y reportar cualquier fricción.<br>2. **Apropiación de ficha y defensa:** revisar [ficha-terreno.md](ficha-terreno.md) y [qa-jurado.md](qa-jurado.md) (alcances separados US$50M Dictuc vs US$35M plan readecuado vs 58.000 UF Holanda, permisos MTT/Seremitt/DOM/SEA, modelo B2B2G + B2B).<br>3. **Validación Executive Brief:** exportar `.html`/`.md` desde la UI, revisar lenguaje de directorio y ensayar sus bloques (`0:00–0:40` y `3:25–4:00`). | `./scripts/verify_e2e.sh` verificado por tercero + ajustes finales en ficha/Q&A + bloques cronometrados. |
| **Diego Muñoz** *(Core, Integración & QA Visual)* | `feat/pass3-polish` *(sobre `main`)* | `frontend/**` · `backend/src/digital_twin/infrastructure/integrations/` | 1. **QA visual en navegador real (Pass 3):** Playwright/Chromium (`1280×720` y `1440×900`), mapa base con calles reales + marcador `PC207`, flujo PDF Mistral, descarga Brief y prueba offline.<br>2. **Hardening integraciones:** probar `inkling-2-mini` en vivo y afinar `source_url` específica de Red Movilidad en `croma_adapter.py`.<br>3. **Integración y freeze:** mergear `docs/viabilidad-juani` + `feat/optimizador-rodolfo` (+ botón en UI), correr `./scripts/verify_e2e.sh` final y preparar sus bloques (`0:40–1:15` y `2:00–2:45`). | 0 errores en consola/navegador, `./scripts/verify_e2e.sh` en verde y demo congelada. |

---

## 3. Regla de integración y ensayo final

1. **Orden de merge a `main`:** `docs/viabilidad-juani` → `feat/optimizador-rodolfo` → `feat/pass3-polish` → verificar `./scripts/verify_e2e.sh` completo.
2. **Pitch de 4:00 ([guion-demo.md](guion-demo.md)):**
   - **0:00–0:40 · Juan Ignacio:** problema Costanera + Hospital Metropolitano y por qué mirar colas por calle.
   - **0:40–1:15 · Diego:** Base vs Propuesta con misma huella de demanda (`1.680 = 1.680`).
   - **1:15–2:00 · Rodolfo:** lectura de colas, traslado (`20 → 22`), sensibilidad y optimizador sin traslado.
   - **2:00–2:45 · Diego:** capas Censo/OSM/Red + Croma en vivo + PDF → Mistral → confirmación humana.
   - **2:45–3:25 · Rodolfo:** rango VPN B2B por atraso/rediseño.
   - **3:25–4:00 · Juan Ignacio:** ficha de terreno, modelo B2B2G + B2B, brechas explícitas y qué validar en terreno.
