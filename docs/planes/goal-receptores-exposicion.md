# Goal: la ciudad como modelo — receptores y exposición

Estado: propuesto, sin construir. Rama de trabajo: `diego`. Última revisión del plan: 2026-12-06.

## Prompt para pegar en Claude

```
/goal Implementa por completo docs/planes/goal-receptores-exposicion.md (léelo entero primero).
Orquesta con subagentes como indica la sección «Orquestación»: tú coordinas, integras y haces los commits; los subagentes Haiku 5.5 y Sonnet 5.5 ejecutan tareas concretas con archivos propios. Trabaja en la rama `diego` mediante un worktree temporal (no toques la carpeta compartida). No hagas push ni PR. Un commit por porción con el gate en verde. Llama al advisor antes de construir y antes de terminar. Para al terminar la Definición de hecho, o antes si se activa una «Parada obligatoria».
```

## 1. Por qué

El modelo no puede ser solo vial. Una cola frente a un hospital, un colegio o un paradero con mucha gente daña distinto que una cola frente a un muro. Hoy el motor mide colas y demora; no sabe **quién** está junto a esa cola.

Ya existe una versión mínima: `hospital_access_criterion` y `exposed_population_criterion` en `backend/src/digital_twin/application/option_criteria.py`, con `domain/exposure.py` (manzanas censales a ≤ `buffer_m` de tramos con cola) y `SensitiveSite` en `domain/models.py` (`kind: hospital | clinica | otro`, `link_ids` puestos a mano en el caso). Este goal **generaliza** eso: tipos de receptor, fuente y estatus por receptor, asignación a tramos por distancia y un criterio aditivo de exposición por tipo.

## 2. Reglas que no se negocian

1. **Clean Architecture** (`AGENTS.md`): `domain/` puro, `application/` solo importa `domain/`, `infrastructure/` implementa puertos, `interfaces/` es HTTP. `tests/test_architecture_boundaries.py` debe seguir en verde.
2. **Evidencia**: todo dato lleva `observado | publicado | estimado | supuesto`, con fecha, unidad, alcance y URL. Sin fuente → `supuesto`. No se asume de memoria.
3. **Inkling no calcula ni define**: solo reúne receptores desde Croma o Firecrawl y redacta. El **código** asigna a tramos y mide. Inkling elige entre ids del registro; nunca crea variables ni métricas.
4. **No hay PM2.5, ruido, daño ni salud**: el motor no tiene emisión ni dispersión (`env.emissions` y `env.noise` son nivel B en `domain/variables.py`). Lo honesto es **exposición**: veh·min de cola y derrame junto a receptores, `estimado`, con método declarado. Prohibido presentar cifras de contaminación o efectos en salud.
5. **Neutro idéntico**: con receptores vacíos o en valor neutro, Costanera debe dar exactamente el mismo resultado que hoy (mismos viajes, misma demora, mismo frente de Pareto). Hay que probarlo con un test de regresión.
6. **Aditivo**: el criterio nuevo no cambia el eje de movilidad ni los ejes existentes; se suma. Los pesos existentes siguen funcionando.
7. **Misma demanda**: `completados + pendientes == solicitados` en toda comparación.
8. **Fuentes**: Croma primero (`api.croma.run`, catálogo revisado 2026-12-06: no sirve censo, salud, educación ni aire de Chile), Firecrawl de respaldo con la lista de `backend/data/fuentes_firecrawl.json`. Las reglas (dominios verificados, orden, tope de 2 llamadas, https) viven en el servidor y no se relajan.
9. **Secretos**: solo comprobar presencia de claves, nunca imprimirlas. No uses nombres, correos ni datos del usuario en llamadas a servicios externos.
10. **Git**: rama `diego`, worktree temporal en el scratchpad, **sin push ni PR**, un commit por porción, mensajes en español con el tipo (`feat`, `fix`, `test`, `docs`).
11. **Gate de cada commit**: `cd backend && uv run --extra dev pytest` y, si tocas frontend, `cd frontend && npx tsc --noEmit && npx vitest run`. Línea base al empezar: backend 445 verdes, frontend 250 verdes. Ruff tiene errores previos en `src`: no es parte del gate y no se corrigen aquí.

## 3. Diseño

### 3.1 Dominio (`backend/src/digital_twin/domain/`)

- `receptors.py` (nuevo, puro): `ReceptorKind` = `salud | educacion | jardin | paradero | otro`; `Receptor(id, nombre, kind, lat, lon, fuente_nombre, fuente_url, fecha, estatus, alcance)`. Peso por tipo (`KIND_WEIGHT`) **solo como supuesto declarado**, con valor neutro 1.0 para todos los tipos y rótulo `supuesto`; no inventar ponderaciones «de memoria».
- Asignación `assign_to_links(receptors, links, max_dist_m)`: cada receptor se asigna a los tramos cuyo trazado queda a ≤ `max_dist_m` (supuesto, editable, por defecto 80 m). Reutiliza `domain/geometry.py` (`haversine_m`, `densify_polyline`). Determinista y sin I/O.
- `SensitiveSite` se mantiene compatible: los casos existentes con `kind: hospital | clinica | otro` y `link_ids` a mano siguen cargando igual. Un adaptador convierte cada `SensitiveSite` en `Receptor` (kind `salud` para hospital y clínica) con estatus del caso.

### 3.2 Aplicación (`application/`)

- Criterio nuevo `receptor_exposure_criterion(...)` en `option_criteria.py` (o `receptor_criteria.py` si el archivo crece mucho): para cada tipo, veh·min de cola y de derrame en los tramos asignados a receptores de ese tipo, usando `link_metrics` del resultado simulado (`avg_queue_veh × horizonte`, como `hospital_access_criterion`). Salida por tipo en `detail`; valor agregado = suma ponderada con `KIND_WEIGHT` neutro.
- `Criterion`: `key="receptor_exposure"`, `unit="veh·min"`, `status=ESTIMADO`, `method` explícito («cola simulada junto a receptores asignados por distancia ≤ X m»), `sources` con las URLs de los receptores, `notes` con límites y receptores sin fuente (→ `supuesto`).
- Eje nuevo `receptor_exposure` en `_axes` y `WEIGHTABLE` de `application/options.py`. Se descarta del Pareto si algún candidato no tiene dato (misma regla de `axes_dropped`). No se asigna nunca métrica vial a medidas no simulables.
- Guarda de decisión: si la propuesta aumenta la exposición de un tipo sensible (`salud`, `educacion`, `jardin`) respecto de la base, queda como **alerta** en el resultado (sin cambiar la simulación), igual que las alertas de derrame.
- `decision_brief.py`: añadir el eje a `AXIS_LABELS` («fila junto a hospitales, colegios y paraderos»), sin tocar las reglas del validador. Verificar que `unidad_y_estatus_por_eje` lo cubre.

### 3.3 Fuentes (`application/city_context.py`, `infrastructure/`)

- Puerto `ReceptorSource` en `application/` y adaptadores en `infrastructure/`:
  - **Croma**: paraderos y servicios que `api.croma.run` cubra (Red Movilidad `/cl/red-movilidad/stops-search/v1`; el pre-fetch ya existe en `DataToolbox.prefetch_transporte`). Reusar esa consulta, no duplicarla.
  - **Firecrawl**: salud (DEIS/MINSAL), educación (MINEDUC), con semillas de `fuentes_firecrawl.json`. Entrega **registros con URL y fecha**, no cifras sueltas.
- Inkling (`variable_selection.py`, prompt `select_variables_agent.md`) puede pedir receptores, pero el resultado pasa por el validador de `domain/receptors.py` (coordenadas válidas, kind del enum, URL en dominio verificado). Todo lo que no valida se descarta con motivo.
- Receptor sin fuente verificable → `supuesto`, visible como tal.

### 3.4 Interfaces y frontend

- Exponer receptores y exposición por tipo en `/options/evaluate` (campo aditivo; los clientes viejos no se rompen).
- Frontend (`frontend/src/domain/options.ts`, `presentation/workspace/AdjustOptions.tsx`): mostrar la exposición por tipo con su estatus y la alerta de tipos sensibles. Seguir `docs/decisiones/principios-ux.md` y `manual-marca.md`. Sin jerga: «cola junto a un hospital», no «veh·min».

## 4. Orquestación (hyper eficiente)

**Principios**: tú (el Claude principal) no escribes lo que un subagente puede escribir. Tú lees este documento, creas el worktree, coordinas, integras, corres el gate y commiteas. Cada subagente recibe: objetivo en una línea, archivos que **puede** tocar (lista cerrada, sin solapes entre subagentes), contrato de entradas y salidas, criterio de «listo» y el recordatorio «NO commit, NO push». Lanza en paralelo todo lo independiente en **un solo mensaje**. Dale a cada subagente el contexto mínimo; no le pases la conversación.

**Modelos**: Haiku 5.5 para lectura, inventario, comprobaciones y QA mecánico. Sonnet 5.5 para implementar y para revisar con criterio. El advisor lo llamas tú, no un subagente.

### Fase 0 — Preparación (tú + 2 Haiku en paralelo)

| Agente | Modelo | Tarea | Puede tocar | Entrega |
|---|---|---|---|---|
| H0-a | Haiku 5.5 | Inventario: dónde viven los casos (`cases/`), qué casos traen `sensitive_sites`, y qué tramos tienen `coordinates`. Solo lectura. | nada | Lista corta de archivos y tramos reales de Costanera |
| H0-b | Haiku 5.5 | Línea base: correr el gate completo en el worktree y reportar conteos | nada | «backend N verdes, frontend M verdes», y cualquier fallo previo |

Luego **advisor** (diseño). Ajusta el plan si lo pide.

### Fase 1 — Dominio y criterio (3 Sonnet en paralelo)

| Agente | Modelo | Tarea | Archivos propios |
|---|---|---|---|
| S1-a | Sonnet 5.5 | `domain/receptors.py` (tipos, `Receptor`, `assign_to_links`, adaptador desde `SensitiveSite`) + `tests/test_receptors_domain.py` (asignación por distancia, borde exacto, sin tramos, determinismo, vacío) | `domain/receptors.py`, ese test |
| S1-b | Sonnet 5.5 | Puerto `ReceptorSource` + adaptador de **paraderos vía Croma** reutilizando el pre-fetch; fake en tests; sin red en pruebas | `application/receptor_ports.py`, `infrastructure/receptors/croma_stops.py`, su test |
| S1-c | Sonnet 5.5 | Adaptador **Firecrawl** de salud y educación: registros con URL y fecha, validación de dominio con `FuentesCatalog`, tope de 2 llamadas | `infrastructure/receptors/firecrawl_sources.py`, su test |

S1-b y S1-c dependen solo del contrato `Receptor` del 3.1: dáselo en el prompt (campos exactos) para que no esperen a S1-a.

Integra, corre el gate, **commit 1**: `feat(ciudad): receptores con tipo, fuente y estatus, asignados a tramos por distancia`.

### Fase 2 — Criterio y eje (2 Sonnet + 1 Haiku en paralelo)

| Agente | Modelo | Tarea | Archivos propios |
|---|---|---|---|
| S2-a | Sonnet 5.5 | `receptor_exposure_criterion` + eje en `options.py` (`_axes`, `WEIGHTABLE`, `axes_dropped`) + alerta de tipos sensibles | `application/option_criteria.py` (solo la función nueva), `application/options.py` |
| S2-b | Sonnet 5.5 | Tests: **neutro idéntico** (Costanera con receptores vacíos = resultado de hoy, comparando antes/después), eje aditivo, pesos existentes intactos, sin dato → eje descartado, receptor sin fuente → `supuesto`, alerta cuando sube la exposición sensible | `tests/test_receptor_exposure.py` |
| H2 | Haiku 5.5 | Verificar `tests/test_architecture_boundaries.py` y que ningún `domain/` importe de afuera; reportar violaciones | nada |

**Advisor** antes de este commit (mecanismo). **Commit 2**: `feat(opciones): criterio aditivo de exposición por tipo de receptor, estimado y con método declarado`.

### Fase 3 — Inkling, decisión y HTTP (2 Sonnet en paralelo)

| Agente | Modelo | Tarea | Archivos propios |
|---|---|---|---|
| S3-a | Sonnet 5.5 | Inkling reúne receptores (Croma → Firecrawl) y pasa por el validador; prompt `select_variables_agent.md` y `variable_selection.py`; tests con modelo falso que intente receptores inválidos y URL fuera de dominio | `application/variable_selection.py`, el prompt, su test |
| S3-b | Sonnet 5.5 | `decision_brief.py` (eje nuevo en `AXIS_LABELS`) + campo aditivo en `/options/evaluate` + prueba de que los clientes viejos siguen funcionando | `application/decision_brief.py`, `interfaces/http/routes_options.py`, `interfaces/http/schemas.py`, tests |

**Commit 3**: `feat(inkling): receptores desde Croma y Firecrawl, validados por el código, y eje de exposición en la ayuda a decidir`.

### Fase 4 — Frontend (1 Sonnet + 1 Haiku)

| Agente | Modelo | Tarea | Archivos propios |
|---|---|---|---|
| S4 | Sonnet 5.5 | Tipos en `frontend/src/domain/options.ts` y panel de exposición por tipo con estatus y alerta, siguiendo `principios-ux.md` | `domain/options.ts`, componente nuevo en `presentation/workspace/` |
| H4 | Haiku 5.5 | QA: `npx tsc --noEmit` y `npx vitest run`; revisar que no aparezca «veh·min», «spillback» ni «aprobada» en textos visibles | nada |

**Commit 4**: `feat(frontend): exposición por tipo de receptor con estatus y alerta de tipos sensibles`.

### Fase 5 — Cierre (tú + 2 Sonnet en paralelo + advisor)

| Agente | Modelo | Tarea |
|---|---|---|
| S5-a | Sonnet 5.5 | Revisión adversarial **solo lectura** del diff completo: buscar cifras de contaminación o salud, neutro roto, métrica vial asignada a algo no simulable, fuentes sin URL, entradas malformadas que den 500. Hallazgos con archivo:línea y caso de fallo |
| S5-b | Sonnet 5.5 | Prueba en vivo (Croma + Firecrawl reales, claves solo por presencia) de receptores para el caso de Costanera; reporta qué volvió, con URL y fecha, y qué cayó a `supuesto` |

Aplica lo que valga de S5, corre el gate completo, actualiza `docs/decisiones/variables-por-tipo.md` (sección «La ciudad como contexto») con lo realmente construido y lo no construido, **advisor** final, y commit 5: `docs(ciudad): receptores y exposición, alcance real y límites`.

## 5. Definición de hecho

1. Existe `Receptor` con tipo, fuente, fecha, estatus y asignación a tramos por distancia, con tests.
2. Costanera con receptores vacíos da **exactamente** el mismo resultado que antes (test de regresión en verde).
3. El criterio `receptor_exposure` es aditivo, `estimado`, con método y fuentes; sin dato → eje descartado, nunca 0.
4. Inkling reúne receptores desde Croma primero y Firecrawl de respaldo; todo pasa por el validador del código; lo inválido se descarta con motivo.
5. `/options/evaluate` y la ayuda a decidir muestran el eje nuevo; la alerta de tipos sensibles aparece cuando sube la exposición.
6. Frontend con el panel de exposición; sin jerga ni «aprobada».
7. Gate: backend y frontend en verde, `test_architecture_boundaries.py` incluido.
8. Prueba en vivo reportada con lo que volvió de cada fuente, con URL y fecha.
9. Documento actualizado con el alcance real. Ninguna cifra de PM2.5, ruido, daño o salud en ningún lado.
10. Cinco commits en `diego`, sin push.

## 6. Paradas obligatorias (pregunta al humano, no inventes)

- Falta el dato para un tipo de receptor y la única salida sería asumirlo de memoria → déjalo `supuesto` y avisa; no lo rellenes.
- Hay que elegir pesos distintos de 1.0 por tipo de receptor → es decisión del humano, no tuya.
- Un cambio rompe el resultado de Costanera (neutro idéntico) y no se arregla sin cambiar el motor → para y reporta.
- Un dominio nuevo de Firecrawl no pertenece a un organismo verificado → no lo agregues a la lista blanca sin confirmación.
- Cualquier cosa que pida push, PR o tocar la carpeta compartida.

## 7. No hacer

- No calcular ni mostrar PM2.5, ruido, emisiones, daño ni efectos en salud.
- No cambiar la matemática de colas del motor.
- No dejar que Inkling asigne receptores a tramos ni calcule exposición.
- No relajar las reglas de Firecrawl (dominios, orden con Croma, tope de 2 llamadas, https).
- No resolver `demand.trip_rate`: sigue bloqueado por falta de tamaño del proyecto y de una tasa con fuente, fecha y URL.
- No corregir los errores previos de ruff ni refactorizar fuera de los archivos propios de cada subagente.
