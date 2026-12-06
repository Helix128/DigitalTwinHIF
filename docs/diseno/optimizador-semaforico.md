# Guía técnica · Optimizador semafórico sin traslado de colas (para Rodolfo)

Documento auto-contenido para que puedas hacer `git pull` y desarrollar el módulo de optimización de reparto de verde y desfase respetando la **Clean Architecture** del proyecto.

---

## 1. Dónde estamos hoy en el repositorio

El MVP ya está implementado, integrado y verificado de punta a punta (`45 passed`, frontend en `MapLibre GL`, scripts E2E):

- **Casos activos en `cases/`:**
  1. [costanera_nueva_tajamar.json](../../cases/costanera_nueva_tajamar.json) — Escenario 1 principal (`int_tajamar`, `int_tobalaba`).
  2. [costanera_holanda_hospital.json](../../cases/costanera_holanda_hospital.json) — Escenario 2 secundario (obra Holanda frente al Hospital Metropolitano + REM-20).
  3. [el_cortijo_patagonica.json](../../cases/el_cortijo_patagonica.json) — Escenario 3 opcional (Conchalí / Vespucio Norte, caso del auspiciador Patagónica).
- **Capas reales descargadas en `cases/layers/` y `cases/cache/`:** OSM (`285` vías + `747` edificios Costanera; `273` vías El Cortijo), INE Censo 2024 (`115` manzanas, `12.098` personas / `7.784` viviendas), Croma Red Movilidad (`405`, `405c`, `445c`, `C03`, `C33c` + `PC207` + Ley 20.958 + Contraloría + CMF) y DEIS REM-20.
- **Motor determinista ya construido:** [discrete_queue_engine.py](../../backend/src/digital_twin/infrastructure/simulation/discrete_queue_engine.py) ejecuta paso discreto (`dt_s=1..15`, default `5 s`), almacenamiento finito, bloqueo aguas arriba (*spillback*), espera exterior contabilizada, `horas-persona` (`total_person_delay_hours`) y conservación exacta `completados + pendientes == solicitados`.

---

## 2. El problema exacto que resuelve el optimizador

Hoy en `costanera_nueva_tajamar`, la propuesta fija (`default_proposal`) reduce la demora total, pero **queda rechazada en carga media y alta**:
- En carga media (`dem_mid`): demora baja de `5.275,1` a `1.037,8 veh·min`, pero la cola máxima en `lk_tajamar_south_in` (transversal) sube de `20` a `22` vehículos y activa la alerta de traslado.
- En carga alta (`dem_high`): además empeora el derrame en `lk_ab_mid`.
- Con los largos de tramo OSM (estimado), el optimizador halla plan factible en Nueva Tajamar con las tres cargas (`dem_mid`: `5.275,1` → `2.831,3 veh·min`; `dem_high`: `10.490,2` → `9.670,6`). El caso infactible es Holanda con `dem_high`: la cola del acceso hospitalario llega a 34/34 (100 %, límite 85 %) y el plan entregado queda igual al base (`1.285,5 veh·min`).

### Formulación objetivo del optimizador
- **Variables de decisión:**
  - `green_s` por cada fase existente en `base_plans` (rango operativo obligatorio `[5, 180]` s).
  - `offset_s` por intersección (ej. `[0, cycle_s)` en pasos de `5 s`).
  - *(Opcional)* mantener el ciclo total fijo por intersección o acotado en `[60, 120]` s.
- **Función objetivo:** minimizar `proposal.total_delay_veh_min` (o `proposal.total_person_delay_hours` si se priorizan personas en buses + autos).
- **Restricciones duras:**
  1. `not comparison.proposal_rejected_for_spillover` (sin aumento crítico en transversales ni empeoramiento de *spillback*).
  2. Saturación de transversales acotada: `max_queue_veh / storage_capacity_veh <= max_transversal_saturation` (por ejemplo `0.85` o no superar la cola del plan base).
  3. Misma demanda y conservación exacta: `completed_trips + pending_trips == requested_trips` (ya garantizado por `CompareScenariosUseCase`).
- **Caso infactible (muy valioso para el jurado):** si en carga alta ningún reparto semafórico logra evitar el traslado o derrame, el optimizador debe devolver `feasible=False`, entregar el mejor plan de compromiso encontrado y reportar explícitamente el límite físico de capacidad del tramo.

---

## 3. Dos opciones de implementación (compatibles con el motor actual)

| Opción | Cómo funciona | Ventajas |
|---|---|---|
| **Opción A · Búsqueda directa sobre el simulador** *(cero dependencias nuevas)* | Evalúa candidatos de `(green_s, offset_s)` en grilla + búsqueda local por coordenadas directamente sobre `DiscreteQueueTrafficSimulator`. Una corrida toma ~15 ms → 40–60 evaluaciones en < 1 s. | Captura 100% la no linealidad exacta de *spillback*, colas finitas y desfases entre dos cruces. |
| **Opción B · Híbrida SciPy HiGHS + validación exacta** | Formula un LP de reparto de capacidad/verdes en `scipy.optimize.linprog(..., method="highs")` para generar semillas factibles y luego valida/afina el `offset_s` en `DiscreteQueueTrafficSimulator`. | Une optimización matemática explícita (HiGHS) con verificación física determinista exacta. Si agregas `scipy`, usa `cd backend && uv add scipy`. |

---

## 4. Guía obligatoria de Clean Architecture (qué tocar y qué NO)

Las fronteras están protegidas por test automático ([test_architecture_boundaries.py](../../backend/tests/test_architecture_boundaries.py)). Todo `uv run pytest` falla si se violan:

1. **`backend/src/digital_twin/domain/models.py`** *(PROHIBIDO importar `scipy`, `numpy`, `fastapi`, `pydantic`, o I/O):*
   - Agregar dataclasses puros e inmutables (`frozen=True`):
     - `OptimizationConstraints(max_transversal_saturation: float = 0.85, min_green_s: int = 10, max_green_s: int = 120, objective: str = "veh_delay")`
     - `OptimizationResult(case_id: str, demand_id: str, feasible: bool, best_proposal: ProposalPatch, comparison: ComparisonResult, iterations_evaluated: int, reason: str)`
2. **`backend/src/digital_twin/application/ports.py`** *(solo `domain/` + stdlib):*
   - Definir `SignalOptimizerPort(Protocol)` con método `optimize(case: CaseStudy, demand_id: str, constraints: OptimizationConstraints) -> OptimizationResult`.
3. **`backend/src/digital_twin/application/use_cases.py`** *(solo `domain/` + stdlib):*
   - Agregar `OptimizeSignalPlanUseCase(case_repo: CaseRepositoryPort, optimizer: SignalOptimizerPort)`.
4. **`backend/src/digital_twin/infrastructure/optimization/`** *(carpeta nueva; aquí SÍ puedes importar `scipy`/`numpy` y `DiscreteQueueTrafficSimulator`):*
   - Implementar el adaptador concreto (por ejemplo `ConstrainedSignalOptimizer`), reutilizando `apply_proposal_patch`, `detect_spillover_alerts` y `DiscreteQueueTrafficSimulator`.
5. **`backend/src/digital_twin/interfaces/http/`** (`schemas.py`, `dependencies.py`, `app.py`):
   - Agregar DTO de entrada (`OptimizeRequestDTO`) y endpoint `POST /api/simulate/optimize`.
6. **`backend/tests/test_optimizer.py`** *(archivo nuevo):*
   - Probar en `costanera_nueva_tajamar` (`dem_low`, `dem_mid`) que el plan óptimo mejora o iguala la demora sin `proposal_rejected_for_spillover`, respeta `completed + pending == requested`, y que `test_architecture_boundaries.py` sigue en verde.

---

## 4.1 Contrato congelado de `POST /api/simulate/optimize`

Para que el frontend (Diego) y el backend (Rodolfo) integren sin fricción:

**Request JSON (`OptimizeRequestDTO`):**
```json
{
  "case_id": "costanera_nueva_tajamar",
  "demand_id": "dem_mid",
  "max_transversal_saturation": 0.85,
  "min_green_s": 10,
  "max_green_s": 120,
  "objective": "veh_delay"
}
```
*(Valores por defecto sugeridos: `demand_id="dem_mid"`, `max_transversal_saturation=0.85`, `min_green_s=10`, `max_green_s=120`, `objective="veh_delay"`).*

**Response JSON (`OptimizationResult`):**
```json
{
  "case_id": "costanera_nueva_tajamar",
  "demand_id": "dem_mid",
  "feasible": true,
  "best_proposal": { "...ProposalPatch (con confirmed_by_human: true)..." },
  "comparison": { "...ComparisonResult..." },
  "iterations_evaluated": 48,
  "reason": "Solución factible sin traslado de colas en transversales."
}
```

**Acuerdo de integración UI y guion:**
- **Frontend:** Diego conecta el botón **"Optimizar sin trasladar cola"** contra este contrato congelado (al mergear `feat/optimizador-rodolfo` o en paralelo).
- **Guion (`1:15–2:00`):** se reservan ~15 s dentro del bloque de Rodolfo en [guion-demo.md](../proyecto/guion-demo.md) para disparar el optimizador y mostrar la solución factible (o el límite físico `feasible=false` en Holanda con carga alta).

---

## 5. Mapa rápido de archivos clave

| Archivo | Para qué mirarlo |
|---|---|
| [models.py](../../backend/src/digital_twin/domain/models.py) | `Network`, `SignalPlan`, `ProposalPatch`, `ComparisonResult`, `validate_proposal_patch()`. |
| [use_cases.py](../../backend/src/digital_twin/application/use_cases.py) | `apply_proposal_patch()`, `detect_spillover_alerts()`, `CompareScenariosUseCase`. |
| [discrete_queue_engine.py](../../backend/src/digital_twin/infrastructure/simulation/discrete_queue_engine.py) | Cómo evalúa fases, desfases (`offset_s`), saturación y *spillback*. |
| [costanera_nueva_tajamar.json](../../cases/costanera_nueva_tajamar.json) | IDs exactos de cruces (`int_tajamar`, `int_tobalaba`), fases y tramos (`lk_tajamar_south_in`, `lk_tobalaba_south_in`). |
| [test_architecture_boundaries.py](../../backend/tests/test_architecture_boundaries.py) | Reglas AST de Clean Architecture que deben seguir pasando. |

---

## 6. Comandos para arrancar en tu máquina tras `git pull`

```bash
# 1. Crear .env local (solo la primera vez)
cp .env.example .env

# 2. Instalar dependencias Python y correr las 45 pruebas actuales
cd backend
uv sync --extra dev
uv run pytest -v

# 3. Levantar API local (http://localhost:8000/docs)
uv run uvicorn digital_twin.interfaces.http.app:create_app --factory --reload

# 4. (En otra terminal) Levantar Frontend (http://localhost:5173)
cd frontend
pnpm install
pnpm dev

# 5. Verificación completa integrada (tests + HTTP + build TS)
./scripts/verify_e2e.sh
```
