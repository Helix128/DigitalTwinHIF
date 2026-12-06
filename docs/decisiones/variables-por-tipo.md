# Variables por tipo de proyecto (propuesta, sin implementar)

Estado: **en implementación** (rama `diego`).

| Paso | Estado |
|---|---|
| 1. Persistir tipo y familia en el proyecto; «Ajustar» ordena por familia | Hecho |
| 2. Registro (`domain/variables.py`), compuerta de admisión y de regresión | Hecho |
| 3. Selector Inkling con heurística de respaldo (`application/variable_selection.py`, `/api/projects/{id}/variables`) | Hecho |
| 4. Mecanismos de motor: M4 peso por vehículo y M6 tiempo perdido (hechos), M5 ventana y M7 escalonar (pendientes) | En curso |
| 5. Ejecutor acotado con razonamiento y herramientas | Pendiente |
| 6. Candidatos del optimizador sin semáforo | Pendiente |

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

## Pendientes de verificar antes de codificar

- Si el motor usa `pedestrian_phase` hoy.
- Qué devuelve `build_pool` cuando no hay semáforos.
- Fuente y fecha de cada tasa de generación de viajes antes de ponerla como `publicado`.
