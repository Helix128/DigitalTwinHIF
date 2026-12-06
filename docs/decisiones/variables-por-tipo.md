# Variables por tipo de proyecto (propuesta, sin implementar)

Estado: **en implementación** (rama `diego`).

| Paso | Estado |
|---|---|
| 1. Persistir tipo y familia en el proyecto; «Ajustar» ordena por familia | Hecho |
| 2. Registro (`domain/variables.py`), compuerta de admisión y de regresión | Hecho |
| 3. Selector Inkling con heurística de respaldo (`application/variable_selection.py`, `/api/projects/{id}/variables`) | Hecho |
| 4. Mecanismos de motor M4 a M7 | Hecho (M7 también como palanca de propuesta) |
| 5. Ejecutor acotado con razonamiento y herramientas (`application/bounded_agent.py`) | Hecho |
| 6. Candidatos del optimizador sin semáforo (`service_moves`) | Hecho (incluye `stagger_moves`) |

## Problema

«Ajustar» muestra las mismas pestañas (Intersecciones, Calles y pistas, Demanda) para un semáforo, un mall, un aeropuerto o un edificio. El tipo de proyecto solo se usa al extraer documentos y para el radio de área. `catalog()` (`application/assumptions.py`) solo emite `signal_plans.*`, `links.*`, `demand.*.flows` y `occupancy.*`.

## Regla de admisión

Una variable llega al panel solo si cumple las tres condiciones:

1. El motor la lee.
2. Un test de sensibilidad muestra que moverla cambia demora o viajes completados.
3. Declara estatus (`observado`, `publicado`, `estimado`, `supuesto`), unidad y rango.

Inkling **elige** entre variables registradas; nunca define una nueva.

## Niveles

| Nivel | Significado | ¿Llega al panel? |
|---|---|---|
| A. Simulada | El motor la lee y pasa el test de sensibilidad | Sí |
| B. Registrada sin modelo | Existe como idea con fuente, sin mecanismo | Solo como «no simulado», no activable |
| C. Idea | Brainstorm | No, solo este documento |

## Rol: calibración o palanca

Esto decide si se puede comparar base contra propuesta con los mismos viajes.

- **Calibración:** cambia cuántos viajes hay o cómo son. Se aplica **igual** a base y propuesta. No puede ser palanca, porque rompería `completados + pendientes == solicitados` entre escenarios.
- **Palanca:** cambia cómo se atiende la misma demanda. Solo las palancas entran al optimizador.

## Mecanismos de motor (pocos) y las variables que parametrizan (muchas)

| Mecanismo | Estado en el motor | Rol |
|---|---|---|
| M1 Capacidad de servicio de un tramo (`saturation_flow_vph`) | Existe | Palanca |
| M2 Almacenamiento de cola (`storage_capacity_veh`) | Existe | Palanca |
| M3 Plan de semáforo (verde, amarillo, todo rojo, desfase) | Existe | Palanca |
| M4 Peso por tipo de vehículo (PCE) en cola y descarga | **Nuevo** | Calibración |
| M5 Pérdida de capacidad por ventana horaria (detención de buses, carga y descarga, cierre por faena) | **Nuevo** | Palanca |
| M6 Tiempo perdido por fase y largo de ciclo | **Nuevo** | Palanca |
| M7 Desplazamiento o dispersión de la hora de salida (escalonar) | **Nuevo** | Palanca (mantiene el conteo) |
| M8 Generación de viajes por unidad del proyecto | Parcial (`demand.*`) | Calibración |
| M9 Ocupación y reparto por modo | Existe (`occupancy.*`) | Calibración |

## Brainstorm por familia

Todas las variables salen de un mecanismo de la tabla anterior. Marco el nivel provisional.

### Acceso (mall, supermercado, hospital, clínica, colegio, condominio, oficinas, bodega, puerto)

| Variable | Mecanismo | Nivel | Notas |
|---|---|---|---|
| Tasa de servicio de barrera o control | M1 | A | Hoy es `saturation_flow_vph` sin etiqueta propia |
| Número de pistas de ingreso o de salida | M1 | A | Existe como `links.*.lanes` |
| Cola interior disponible (rampa, playa) | M2 | A | Existe como almacenamiento |
| Tasa de servicio con control de seguridad (hospital, puerto) | M1 | A | Misma variable con otra etiqueta |
| Bahía de subida y bajada (colegio, clínica) | M2 + M5 | A tras M5 | |
| Escalonar horarios de entrada o salida (colegio, oficinas, turnos) | M7 | A tras M7 | Palanca típica |
| Proporción de camiones | M4 | A tras M4 | Distingue puerto, bodega y CD de un mall |
| Ventana de carga y descarga | M5 | A tras M5 | |
| Viajes por m², camas, matrícula o departamentos | M8 | A como calibración | La tasa se cita (Croma, LeyChile) o queda como supuesto |
| Reparto de ingreso entre portones | M1 | A | Reasigna origen de los viajes con el mismo total |
| Pase electrónico o lector de patente | M1 | B | Solo como valor del servicio |
| Reserva de horas (citas) | M7 | B | |
| Estacionamiento: plazas libres, rotación | — | B | Sin modelo de búsqueda de plaza |

### Cruce (semáforo, rotonda, paso a desnivel)

| Variable | Mecanismo | Nivel |
|---|---|---|
| Verde, amarillo, todo rojo, desfase | M3 | A (existe) |
| Largo de ciclo | M6 | A tras M6 |
| Tiempo perdido por fase | M6 | A tras M6 |
| Pistas por aproximación | M1 | A |
| Flujo de saturación por aproximación | M1 | A |
| Fase peatonal | M3 | A si el motor la usa; si no, B |
| Capacidad de rotonda por entrada | M1 | A |
| Prioridad al bus | M3 + M5 | B |
| Giros prohibidos | — | B |

### Corredor (ciclovía, ensanche, cambio de sentido, cierre por obra, feria, autopista)

| Variable | Mecanismo | Nivel |
|---|---|---|
| Pistas por tramo | M1 | A (existe) |
| Velocidad libre | tiempo libre del motor | A (existe) |
| Cierre de pista por ventana horaria | M5 | A tras M5 |
| Capacidad residual por obra | M1 + M5 | A tras M5 |
| Peso de buses y camiones | M4 | A tras M4 |
| Desvío por cierre | cambia rutas | B |
| Peaje (tiempo de servicio) | M1 | A |

### Barrio (universidad, loteo, metro, estadio, parque, aeropuerto)

| Variable | Mecanismo | Nivel |
|---|---|---|
| Escalonar la salida masiva (evento, campus) | M7 | A tras M7 |
| Ocupación por vehículo | M9 | A (existe) |
| Viajes generados por unidad | M8 | A como calibración |
| Capacidad de cada acceso | M1 | A |
| Cola interior de cada acceso | M2 | A |
| Proporción de buses alimentadores | M4 | A tras M4 |
| Reparto por modo | M9 | B (hoy solo ocupación por modo, no cambio de modo) |

### Sin modelo (se muestran como «no simulado»)

Cartel o señalética, ruido, emisiones, paisaje, seguridad vial por accidentes, comportamiento de búsqueda de estacionamiento. El motor no los calcula, así que no se pueden activar.

## Cómo decide Inkling

1. **Precedencia** (igual que `extraction_profiles`): tipo elegido por el usuario, luego Inkling, luego heurística por familia. Si Inkling no responde, la heurística deja el panel usable.
2. Inkling recibe el resumen del proyecto, la familia y el registro filtrado por `applies_to`. Devuelve `{id, activar, motivo, cita?}`.
3. Se descarta todo id que no esté en el registro o que no aplique al tipo, igual que `validate_suggestions`.
4. El conjunto activo **se guarda en el proyecto**: ids, motivos, citas, modelo y fecha. No se vuelve a preguntar en cada corrida, para que el gemelo sea reproducible. Base y propuesta usan el mismo conjunto.
5. El usuario puede activar o desactivar a mano. Nada se aplica sin su confirmación.

## Razonamiento y herramientas con límites

Se extrae el bucle de `application/data_agent.py` (`Budget`, `MAX_STEPS`, `TIMEOUT_S`, `MAX_TOOL_CALLS_PER_TURN`, `seen_urls`) a un ejecutor reutilizable y se agrega:

- Detección de repetición por (herramienta, hash de argumentos). Una llamada repetida se rechaza y se avisa al modelo.
- Corte por falta de progreso: N pasos seguidos sin evidencia nueva.
- **Una** pasada de autorrevisión como máximo, con el borrador y la lista de errores de validación.
- Un enrutador decide cuándo hace falta razonar. La selección simple de variables no usa herramientas.
- Cupo compartido con Croma (ya existe) y tope de tiempo total.
- Test con un modelo falso que pide herramientas sin parar, para demostrar que termina.
- La IA nunca calcula métricas viales ni financieras.

## Compuertas de regresión

- Con variables nuevas en su valor neutro, Costanera produce **exactamente** el mismo resultado de hoy.
- `validate_invariants()` y `tests/test_architecture_boundaries.py` en verde en cada paso.
- Test de paridad registro ↔ etiquetas del frontend, con el patrón de `test_project_types_parity.py`.

## Orden de implementación

1. Persistir el tipo en el proyecto y pasarlo a «Ajustar».
2. Registro de variables en `domain/`, compuerta de admisión y compuerta de regresión.
3. Selector Inkling con heurística de respaldo y conjunto activo guardado.
4. Mecanismos de motor, uno por vez: M4 y M7 primero, luego M5 y M6.
5. Ejecutor acotado con razonamiento y herramientas.
6. Candidatos del optimizador para tipos sin semáforo (ajuste de servicio y escalonamiento).

## Pendientes de verificar antes de codificar (resueltos al implementar)

- Si el motor usa `pedestrian_phase` hoy.
- Qué devuelve `build_pool` cuando no hay semáforos.
- Fuente y fecha de cada tasa de generación de viajes antes de ponerla como `publicado`.

## Estado de los mecanismos (paso 4)

| Mecanismo | Variable | Cómo entra | Nota |
|---|---|---|---|
| M4 peso por vehículo | `pce.<modo>` (`fleet.pce`) | Supuesto de entrada | Cola y descarga en equivalentes de auto, con deuda para que un vehículo pesado no bloquee. |
| M6 tiempo perdido | `...phases.<fase>.lost_time_s` (`signal.lost_time`) | Supuesto de entrada | Descuenta presupuesto en el primer paso del verde y se perdona al cerrar; no suma al ciclo. |
| M5 pérdida por ventana | `links.<id>.window_*` (`curb.window_capacity_loss`) | Supuesto de entrada | Con 0 % devuelve la capacidad exacta. |
| M7 escalonar | `demand.<id>.stagger_min[<acceso>]` (`demand.stagger`) | Supuesto de entrada | Nunca comprime; mismos viajes, solo cambia `depart_s`. |

Con todo en valor neutro, `tests/test_regression_gate.py` confirma que Costanera no cambia.

### Escalonar como palanca de propuesta: hecho

`ProposalPatch.stagger_overrides` (`{acceso: minutos}`) reparte las salidas del acceso en la demanda de la Propuesta; Base conserva la original. Garantías:

1. **Segundo invariante** (`ComparisonResult.validate_invariants`): con escalonado, `trip_set_fingerprint()` (ids, orígenes, rutas, modos, ocupación, peso; sin `depart_s`) debe coincidir entre Base y Propuesta, y `verify_only_departures_moved` exige que solo difieran las horas de los accesos nombrados. Sin escalonado rige la huella estricta de siempre.
2. **Costo de desplazamiento**: los veh·min (y personas·hora) que se movieron se suman a la demora de la Propuesta antes de calcular `delta_delay`, el rechazo y la recomendación. Mover gente de hora no sale gratis.
3. **Marca visible**: `staggered_origins` y `displacement_veh_min` en el resultado, y la recomendación lo declara («Mueve personas de hora… no es un supuesto del caso»).

Candidatos: `stagger_moves` (15 y 30 min por acceso de entrada con demanda; se omiten los que no cambian ninguna salida). El desplazamiento cuenta en el eje de movilidad del optimizador (`mobility_criterion`) y es un supuesto: 1 min movido = 1 min de demora. El CAPEX no tiene comparables (sale sin valor, nunca en cero). En el frontend, una opción que solo escalona no se carga en «Ajustar» (cargarla como supuesto la haría gratis); se evalúa en Opciones. `demand.stagger` pasa a `palanca` y `proposable`.

### Qué puede cambiar hoy una propuesta (`proposable`)

Verdes, desfases, pistas y capacidad de servicio del tramo (vía `LaneOverride` con la misma cantidad de pistas). El resto de las variables simuladas se ajusta como supuesto del caso y afecta por igual a Base y Propuesta.

## Razonamiento acotado (paso 5)

`application/bounded_agent.py` es el bucle reutilizable. `data_agent.py` ya lo usa (sus 27 tests siguen verdes) y la selección de variables también. Límites que aplica:

| Límite | Valor en la selección de variables |
|---|---|
| Pasos y tiempo total | 6 pasos y 45 s (presupuesto compartido con las herramientas) |
| Herramientas por turno / por corrida | 2 / 6 |
| Llamadas repetidas (herramienta + hash de argumentos) | Rechazadas sin ejecutarse |
| Falta de progreso | Tras 2 turnos sin URLs ni documentos nuevos se fuerza el cierre sin herramientas |
| Autorrevisión | Una sola, con la lista de errores de validación (ids inexistentes, ids sin responder, sin palanca) |
| Herramientas ofrecidas | Solo `croma_call` y `list_organismos`; cualquier otra se rechaza |
| Cupo de Croma | El de `CromaGateway` (caché, tope diario y por hora) más 2 llamadas por endpoint |

Un enrutador (`needs_reasoning`) decide cuándo se razona: tipo fuera del catálogo o proyecto con documentos. Un tipo del catálogo, o sin tipo, usa la selección simple con JSON, sin gastar herramientas. Si el agente no entrega una selección válida, se cae a la selección simple y luego a la heurística. Las citas solo se conservan si la URL apareció en un resultado de herramienta de esa corrida. `tests/test_bounded_agent.py` incluye un modelo falso que pide herramientas sin parar y demuestra que el bucle termina.

`data_agent` conserva sus propios topes (12 pasos, 90 s, 3 llamadas por endpoint de Croma) y ahora también rechaza repeticiones y se corta tras 3 turnos sin progreso.

## Candidatos del optimizador sin semáforo (paso 6)

Verificado en el código: `pedestrian_phase` no lo lee el motor (`signal.pedestrian` sigue como «no simulado»), y `build_pool` sin planes de semáforo solo daba «pista adicional» por tramo.

`option_candidates.service_moves` agrega, para cada acceso de entrada **sin semáforo**, +20 % y +40 % de capacidad de servicio con la misma cantidad de pistas (`LaneOverride` con `saturation_flow_vph`, sin pasar el tope de `SAT_FLOW_PER_LANE` del catálogo). Detalles:

- Tipo de intervención nuevo `ACCESS_SERVICE_CAPACITY` (requiere obra). No hay licitaciones comparables de «control de acceso», así que el CAPEX sale **sin valor y como supuesto**, no en cero.
- `_signature` ahora incluye `saturation_flow_vph`; sin eso +20 % y +40 % se habrían deduplicado como la misma propuesta.
- La interfaz ya convertía `saturation_flow_vph` de una opción en el ajuste `links.<id>.saturation_flow_vph`, así que «Usar esta opción» funciona sin cambios.
- Efecto en los casos actuales: solo Escenario 2 (Holanda–Hospital Metropolitano) recibe 2 opciones nuevas (pool de 16, bajo el tope de 40). Escenario 1 y El Cortijo no cambian. La simulación de Base y Propuesta de los tres casos es idéntica (huella de regresión). Luego se añadieron los candidatos de escalonar: solo se ofrecen los que mueven alguna salida (los de 15 min no cambian nada con las salidas ya repartidas), la ventana se mantiene dentro del horizonte, y van al final del pool sin mezclarse: Escenario 1 y El Cortijo siguen probando los mismos 40 candidatos; Escenario 2 prueba 2 más (pool de 18).

## La ciudad como contexto: gente, salud, censo (diseño; fuentes y tope de lo calculable)

Las variables del registro son perillas del motor vial (como hiperparámetros). La ciudad **no** entra como más perillas: cambia **quién carga con la cola** (criterios y guardas) y qué le exige Inkling a la propuesta. El motor sigue siendo vial: no simula peatones, emisiones ni salud.

### Qué sirve Croma de verdad (catálogo público `api.croma.run/catalog`, revisado 2026-12-06: 472 endpoints, 48 de Chile)

| Dato | Fuente real | Cómo se obtiene | Estado |
|---|---|---|---|
| Paraderos, estaciones, rutas, salidas y buses en vivo | Red Movilidad | **Croma** `/cl/red-movilidad/*` | `publicado` (ubicación); frecuencia por paradero es un proxy de gente, no un conteo |
| Normas y dictámenes (uso de suelo, tránsito, salud) | LeyChile, Contraloría | **Croma** `/cl/leychile/*`, `/cl/contraloria-cl/*` | `publicado` |
| Rol de una propiedad | SII Mapas | **Croma** `/cl/sii-mapas/property/v1` | `publicado`, solo por rol |
| Población y viviendas por manzana | INE, Censo 2024 | capa local `cases/layers/censo_2024_costanera.geojson` (solo Costanera); para otras zonas, **Firecrawl** sobre `ine.gob.cl` | `publicado` |
| Atenciones de urgencia, establecimientos de salud | MINSAL / DEIS (REM) | capa local REM-20 (solo hospital del caso); resto por **Firecrawl** sobre `deis.minsal.cl` | `publicado` |
| Colegios, matrícula | MINEDUC | **Firecrawl** sobre `datosabiertos.mineduc.cl` | `publicado` |
| Calidad del aire | SINCA (MMA) | **Firecrawl** sobre `sinca.mma.gob.cl` | `publicado` (medición de estación), no se cruza con el motor |
| Lugares cercanos (salud, colegios, jardines, comercio) | OpenStreetMap | herramienta `overpass_summary` | `observado` por voluntarios, sin garantía de completitud |

**Croma no sirve censo, salud, educación ni aire de Chile.** Esos datos solo se pueden traer por Firecrawl y solo de dominios del registro de organismos verificados (se agregaron `minsal.cl` y `datosabiertos.mineduc.cl`; `mma.gob.cl` cubre SINCA e `ine.gob.cl` ya estaba).

### Croma primero, Firecrawl de respaldo (se hace cumplir en el servidor)

- Antes de que el modelo piense, el servidor consulta Croma con un paquete fijo y barato (`stops-search` alrededor del centro de la red, con caché y cupo). El resultado entra al contexto como dato y sus URLs son citables.
- Firecrawl se ofrece como herramienta `firecrawl_fallback` con una `necesidad` (`transporte`, `normativa`, `censo`, `salud`, `educacion`, `aire`). Para las necesidades que Croma cubre (`transporte`, `normativa`) se rechaza hasta que Croma haya respondido vacío o con error; para las que Croma no cubre se permite directo y la traza lo registra.
- **Lista de fuentes a la mano:** `backend/data/fuentes_firecrawl.json`. Cada fuente declara necesidad, organismo, dominios, páginas semilla (verificadas con 200 el 2026-12-06), qué datos sirve y qué endpoints de Croma la cubren. Al cargar, el servidor exige que cada dominio pertenezca a su organismo **verificado** del registro y que cada semilla sea https dentro de esos dominios; si no, no arranca. Las reglas de dominio y de orden con Croma salen de esta lista (`FuentesCatalog`), no de código. El modelo ve la lista (`fuentes_firecrawl`) pero no la edita: agregar una fuente es un cambio de archivo con revisión.
- Solo dominios verificados (`validate_document_url`), tope propio de llamadas por corrida, llamadas repetidas rechazadas por `BoundedAgent` y citas solo de URLs devueltas.

### Qué se puede calcular y qué no

- **Sí:** exposición = veh·min de cola y derrame en los tramos cercanos a receptores (salud, colegios, jardines, paraderos concurridos), por tipo de receptor. Estatus `estimado`, método declarado, receptores con fuente y estatus propios. Los receptores se asignan a tramos con geometría (distancia al trazado), en código determinista; Inkling reúne registros con fuente, no mide.
- **No:** µg/m³, ruido, «daño» o salud. El motor no tiene emisión ni dispersión (`env.emissions`, `env.noise` siguen en nivel B). Si algún día entran, necesitan un factor de emisión con fuente y fecha, o quedan como supuesto, y aun así el resultado sería exposición, no concentración.
- «Flujo peatonal» inferido de paraderos es un proxy y se rotula así; nunca se presenta como conteo.
- Extiende lo que ya existe: `SensitiveSite` (hoy `kind`, `link_ids`, `context`) pasa a llevar tipo de receptor, fuente y estatus; `exposed_population_criterion` ya usa el censo.

## Pendiente

- Tasas de generación de viajes por tipo (`demand.trip_rate`): falta una fuente publicada con fecha y URL; no se asumen de memoria. Sigue registrada como «no simulada».
- Fase peatonal, prioridad al bus, giros prohibidos, desvío, búsqueda de estacionamiento, cambio de modo, cartel, ruido y emisiones: el motor no las representa.

## Qué variables vienen activas (sin IA ni elección manual)

`VariableSpec.default_for` separa «aplicable» de «activa por defecto»: todas las simuladas se pueden encender a mano, pero cada familia arranca con su receta (`domain.variables.default_active`).

| Familia | Activas por defecto (además de verdes, amarillo, todo rojo y desfase si el caso tiene planes) |
|---|---|
| cruce | tiempo perdido, pistas, capacidad de servicio, velocidad libre, flujo, ocupación |
| acceso | pistas, capacidad de servicio, flujo, ocupación, peso por vehículo, pérdida por ventana, escalonar |
| corredor | tiempo perdido, pistas, capacidad de servicio, velocidad libre, flujo, ocupación, peso por vehículo, pérdida por ventana |
| barrio | pistas, capacidad de servicio, flujo, ocupación, peso por vehículo, escalonar |

Un proyecto **sin tipo** y sin selección guardada (los demos, proyectos antiguos) ve exactamente las variables que existían antes del paso 4 (`LEGACY_IDS`). Al cambiar el tipo de un proyecto se descarta la selección automática (se eligió para otro tipo); la manual se respeta.

## Verificación en vivo

Con las claves de `.env` se probó `POST /api/projects/{id}/variables/select` sobre proyectos de prueba creados desde el demo de Escenario 1:

- Tipo del catálogo («colegio», sin razonamiento): Inkling respondió en 5,5 s, 0 ids descartados, 6 de 13 variables simuladas activas.
- Tipo fuera del catálogo («Terminal de pasajeros de aeropuerto», con razonamiento): respondió en 5,9 s, el agente decidió no usar herramientas (0 llamadas a Croma, 1 paso), 0 ids descartados, 10 de 13 activas.

El camino con herramientas de Croma (consultas, citas verificadas, autorrevisión) está probado con modelos y herramientas falsos; en esa corrida el agente no llegó a consultar fuentes por su cuenta.

### Croma primero y Firecrawl de respaldo: hecho y probado en vivo (2026-12-06)

Hecho: pre-fetch fijo de Croma (`DataToolbox.prefetch_transporte`, paraderos de Red Movilidad a 500 m del centro de la red) en los **dos** caminos (selección simple y razonada); herramienta `firecrawl_fallback` solo en el camino razonado, con orden, dominios y tope en el servidor (`application/city_context.py`); organismos `minsal.cl` y `datosabiertos.mineduc.cl` agregados al registro (ensanchan también la lista blanca de `fetch_document`); prompts reescritos; `pipeline.entorno` y `razonamiento.firecrawl_calls` / `croma_por_necesidad` en la respuesta.

En vivo, con las claves reales y caché temporal:
- Tipo del catálogo («colegio», selección simple): Croma respondió en vivo (`desde_cache: false`, 8 paraderos), 6,7 s, 0 ids descartados.
- Tipo fuera del catálogo («Hospital pediátrico», razonada): 9,0 s, el pre-fetch ya estaba en el contexto (`croma_por_necesidad: {transporte: ok}`, 1 llamada a Croma, 0 a Firecrawl, 1 paso). **El agente siguió sin pedir herramientas por su cuenta**: lo que cambió es que Croma ya no depende de que el modelo lo pida.
- Firecrawl real tras la compuerta: `transporte` rechazado antes de Croma («Consulta Croma primero»); `salud` devolvió 5 resultados, todos de `minsal.cl`.

Límite: que Inkling decida llamar a `firecrawl_fallback` solo se probó con un modelo falso; en vivo se probó la herramienta, no la decisión del modelo.

### Siguiente porción propuesta (receptores y exposición; sin construir)

1. `SensitiveSite` pasa a llevar tipo de receptor (`salud`, `educacion`, `jardin`, `paradero`), fuente y estatus, y se asigna a tramos por distancia al trazado.
2. Criterio nuevo y aditivo: veh·min de cola y derrame junto a receptores, por tipo, `estimado`, con método declarado. El resultado de Costanera y el eje de movilidad no cambian.
3. Inkling reúne los receptores con fuente (Croma, o Firecrawl donde Croma no cubre); el código los mapea y mide. Si algún receptor no trae fuente, queda como `supuesto` y se dice.
