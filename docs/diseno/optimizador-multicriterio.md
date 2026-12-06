# Optimizador multicriterio (más allá de los semáforos)

Estado: implementado en backend (`POST /options/evaluate`). Datos de referencia: archivos JSON en
`cases/references/` (ruta configurable con `REFERENCES_DIR`); las pruebas usan fixtures ficticias en
`backend/tests/fixtures/options/`.

## Principios

- Cada cifra declara estado `observado | publicado | estimado | supuesto`, fuente (URL), método y límites.
- Todos los candidatos se simulan con **la misma demanda** (se compara `fingerprint`) y se exige
  `completados + pendientes == solicitados`; si no, el candidato se descarta con su razón.
- Mistral/LLM, si se conecta (`CandidatePrioritizerPort`), solo propone **qué candidatos probar primero**.
  No puntúa ni calcula. No hay adaptador real conectado todavía.
- Los pesos del usuario se devuelven como `supuesto`, solo reordenan (`ranking`, orden de `front`) y nunca ocultan opciones.

## Catálogo de intervenciones (`domain/interventions.py`)

| Tipo | Simulable | Traducción a `ProposalPatch` | Tipología / unidad de costo |
|---|---|---|---|
| `signal_timing` | sí | `signal_overrides` (10 s entre fases, ciclo preservado) | semaforizacion / interseccion |
| `signal_coordination` | sí | `offset_overrides` (±25 % del ciclo) | semaforizacion / interseccion |
| `add_lane` | sí | `lane_overrides` (+1 pista; capacidad proporcional) | ampliacion_vial / km_pista |
| `emergency_access_priority` | sí | `signal_overrides` (+10 s a la fase que sirve un tramo de `sensitive_sites`) | semaforizacion / interseccion |
| `bus_lane`, `turn_restriction`, `one_way_change`, `pedestrian_crossing` | no | el motor no modela modos, reasignación de rutas ni peatones | ver `domain/interventions.py` |
| `work_phasing`, `loading_window`, `staggered_hours` | no | requieren calendario de faena, reparto o cambio de demanda (rompe «mismos viajes») | gestion_obra / gestion_demanda, mes |

Los no simulables **nunca** reciben métrica vial: aparecen en `complements` con costo unitario por unidad y
casos cercanos, y `road_metrics: null`.

## Criterios

1. **`mobility`** (estimado). Demora total (veh·min), colas máximas por tramo, traslado de fila
   (`queue_transfer`, alertas de `build_comparison_result`), viajes completados/pendientes. Método: simulador de colas discretas.
   Límite: demanda supuesta; modelo mesoscópico simple.
2. **`hospital_access`** (estimado). veh·min en cola acumulados en los tramos de acceso, = Σ cola media × horizonte
   (ley de Little). **Elección documentada:** los tramos salen de `sensitive_sites` en el JSON del caso (explícito,
   reproducible, auditable), no de una derivación OSM `amenity=hospital|clinic`, que depende de capas locales y de
   heurísticas de cercanía; derivar desde OSM queda como mejora. El REM-20 va en `detail.context_observado`
   como contexto **observado**; jamás se le atribuye efecto de la obra ni del candidato. Sin `sensitive_sites`, valor `null`, `supuesto`.
3. **`exposed_population`** (estimado). Personas y viviendas de manzanas INE Censo 2024 a ≤ `buffer_m` (supuesto, 100 m por
   defecto, editable) de tramos con derrame o cola máxima ≥ `queue_share` del almacenamiento (supuesto, 25 %).
   Conteos publicados; la exposición es estimada. Cada manzana se cuenta una vez. Límite: población residente, no llegadas
   horarias de trabajadores ni aforos. Si la capa censal no cubre el caso, valor `null`.
4. **`capex`** (estimado; `supuesto` si N=0). P25/P50/P75 del costo unitario de comparables de la misma tipología y unidad,
   normalizado a UF de la fecha del monto (`UfSeriesPort`), × cantidad de la intervención; ítems se suman (cota amplia, no
   el percentil de la suma). Muestra `n`, URLs, exclusiones (sin cantidad, unidad distinta, moneda sin serie) y equivalente en CLP a la
   `reference_date`. N<3: rango ampliado ×0.5–×2.0 con aviso. N=0 **con obra**: `value=null`, `supuesto` (jamás 0).
   **Reprogramación semafórica** (`requires_works=false` en el catálogo: reparto de verdes, coordinación de desfases, prioridad de
   acceso asistencial): no requiere obra, CAPEX de obra ≈ 0 UF con rango 0–0, estado `supuesto`, nota «Reprogramar no requiere obra; sin
   licitaciones comparables» y `detail.no_works_assumed=true`. No incluye costo de gestión (el catálogo no tiene dato; no se inventa).
   Si un candidato mezcla reprogramación y obra, el cero suma y el resto sale de comparables (`estimado`).
5. **`social_time_cost`** (estimado). Horas-persona de demora simuladas (horizonte de la demanda, sin anualizar) × valor social
   del tiempo (MDSF, publicado). El VST oficial rige para transporte público; usarlo para todos los viajes es un supuesto (declarado en el método).
6. **`social_regulatory_risk`** (publicado, **sin valor escalar**). Ver definición abajo.

## Pareto

Ejes (minimizar): demora de movilidad, viajes pendientes, acceso hospitalario, población expuesta, CAPEX mediano.
Se descartan (y se informan en `axes_dropped`) los ejes con algún valor ausente, salvo CAPEX: solo se descarta si falta en
**todos** los candidatos. Si falta solo en algunos (obra sin licitaciones comparables), esos candidatos son **incomparables en CAPEX**:
no dominan ni son dominados por quienes sí lo tienen, compiten solo entre sí con los otros cuatro ejes, y `notes` los lista. Con
pesos, el peso de CAPEX no se aplica al orden mientras exista algún candidato sin CAPEX (se avisa en `notes`). `social_time_cost` queda fuera del
Pareto por ser una monetización de la movilidad; `social_regulatory_risk` por no ser numérico. Dominancia estricta,
determinista, con empate de vectores idénticos sin dominancia. La opción «sin intervención» (`baseline`) participa.

## Presupuesto y determinismo

`max_candidates` (≤ 40), `timeout_s`, `seed` (mezcla del pool). El plan del optimizador semafórico existente es el primer candidato.

## Fuentes de datos y Mercado Público

Archivos: `tender_comparables.json`, `nearby_cases.json`, `social_prices.json`, `uf_series.json` (los tres primeros según el esquema de I-data;
tolerantes a campos extra). Sin `uf_series.json` los montos en CLP no se normalizan (se excluyen con razón; no se inventa la UF). La vía
Croma/CMF no se usó: el adaptador actual cubre solo búsqueda normativa CMF, no la serie UF.

`MercadoPublicoTenderSource` se habilita solo si `MERCADO_PUBLICO_TICKET` está definido. La API consulta por código, no por texto: se
enriquecen códigos curados en `mercado_publico_codes.json` (`code, typology, unit, quantity`; cantidad y unidad no vienen de la API).
≤ 1 solicitud/s, tope diario local (`MERCADO_PUBLICO_DAILY_LIMIT`, 1000 por defecto; la API documenta 10.000/día por ticket en
https://www.chilecompra.cl/api/), caché en disco 7 días, ticket redactado en logs. Sin ticket, se usa el JSON.

## Definición aprobada (2026-12-06): «influencia social/regulatoria»

Definición: **conteos de eventos publicados** en casos cercanos o de la misma tipología, agrupados por tipo
(`participacion_ciudadana`, `reclamacion`, `recurso`, `mitigacion`, `aprobacion`, …), con fecha, URL y cita. Se ordenan por tipología y
cercanía (distancia al centro del caso cuando hay coordenadas). **No** hay puntaje, índice ni probabilidad; no predice resultados, solo
muestra qué ocurrió en casos análogos. Preguntas abiertas: ¿qué radio/tipologías cuentan como «cercano o similar»?; ¿se
agrupan los tipos de evento tal como los entrega I-data?; ¿se desea un umbral que solo marque «hay antecedentes» sin puntuar?

## Contrato API

`POST /options/evaluate {case_id, demand_profile?, weights?, buffer_m?, queue_share?, max_candidates?, timeout_s?, seed?, reference_date?, use_optimizer?}`
y `GET /references/{comparables|nearby|social-prices}`. Esquemas en `interfaces/http/schemas.py` (`OptionsEvaluateResponseDTO`).
