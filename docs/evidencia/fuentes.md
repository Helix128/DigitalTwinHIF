# Fuentes de datos y límites

La evidencia del MVP se toma de publicaciones oficiales localizadas o extraídas con Croma. La institución emisora es la fuente y Croma es el canal de acceso. Alcance vigente de la consulta: Costanera Center (Escenario 1 Andrés Bello–Nueva Tajamar y Escenario 2 Holanda–Hospital Metropolitano). Chacabuco queda como caso futuro. [Perímetro y contingencia](../decisiones/alcance.md)

## Inventario para Costanera Center

| Insumo | Fuente oficial | Acceso y estado | Uso en el MVP |
|---|---|---|---|
| Residentes y viviendas del entorno | [INE, Censo 2024, capa de manzanas](https://services5.arcgis.com/hUyD8u3TeZLKPe4T/arcgis/rest/services/Censo2024_v2/FeatureServer/6) | **Publicado.** Recorte de 115 manzanas en `cases/layers/censo_2024_costanera.geojson`. Describe residencia, no demanda horaria. | Contexto de exposición. La demanda horaria sigue como **supuesto**. |
| Huellas de edificios | [OpenStreetMap](https://www.openstreetmap.org/copyright/es) | **Publicado.** 747 huellas en `cases/layers/osm_costanera_buildings.geojson`, capturadas el 5-12-2026. | Capa visual de contexto. |
| Largos de tramo (`length_m`) | [Geofabrik, extracto de Chile](https://download.geofabrik.de/south-america/chile.html) (OpenStreetMap, índice local) | **Estimado.** Extracto con `data_timestamp` 2026-12-05T21:22:02Z; evidencia `ev_largos_osm` en `cases/costanera_nueva_tajamar.json` y `cases/costanera_holanda_hospital.json`. 9 de 10 tramos; `lk_ab_holanda_out` conserva su valor previo (supuesto). | Largo del eje de la vía bajo la polilínea del tramo, no largo útil de fila. `storage_capacity_veh`, `lanes`, `pce` y tiempo perdido siguen **supuesto**. |
| Recorridos y paraderos de bus | [Red Movilidad](https://www.red.cl/) vía Croma | **Publicado.** Caché en `cases/cache/croma_red_geometries.json` y `cases/cache/croma_stop_pc207.json`; corte 16-11-2026. | Oferta programada. La ocupación de buses es una brecha. |
| Historial normativo y dictámenes | Contraloría y CMF vía Croma | **Publicado.** Caché en `cases/cache/croma_legal_cmf.json`. CMF indexa normativa general, no estados financieros de emisores. | Antecedentes documentales, sin atribuir pérdidas contables. |
| Capacidad hospitalaria | [DEIS, REM-20](https://datos.gob.cl/dataset/indicadores-hospitalarios-rem20/resource/657cc933-eac8-4bfc-b004-c4d6dcd988a8) | **Observado** (registro administrativo, 2021). | Contexto del Escenario 2; la atribución a obras requiere más evidencia. |
| Aforos por giro y programación semafórica | [UOCT/Subtrans, ficha ChileAtiende](https://www.chileatiende.gob.cl/fichas/23628-solicitar-informacion-de-transito) | Ficha localizada; describe un trámite de cotización. Aforos y plan local sin confirmar. Brecha declarada en ambos casos. | En su ausencia, viajes sintéticos y plan base de referencia, rotulados **supuesto**. Detalle de cada tiempo en [supuestos-semaforos.md](supuestos-semaforos.md). |
| Colas y capacidad de descarga | Operación UOCT, mandante y conteo de terreno | Sin series locales confirmadas. | Estimar almacenamiento con longitud útil declarada; rotular **supuesto** lo no medido. |
| Ocupación de buses | Operador (DTPM / Red) | No entregada por Croma. Brecha declarada en Nueva Tajamar. | Ocupación por modo como **supuesto**. |
| Cronograma de obra y acceso asistencial (Holanda) | Municipalidad de Providencia, hospital, Seremitt | Brechas declaradas en el caso Holanda: cronograma efectivo, ambulancias, material particulado en fachada. | Pendiente de solicitud formal. |

Los `data_gaps` de cada caso están en `cases/costanera_nueva_tajamar.json` y `cases/costanera_holanda_hospital.json`; ver también el [expediente Costanera](costanera-center.md).

## Caso futuro: Chacabuco

Inventario conservado para un caso no implementado en `cases/`.

| Insumo | Fuente oficial | Acceso por Croma y estado | Uso en el MVP |
|---|---|---|---|
| Red urbana y longitud de tramos | [SECTRA Biobío](https://www.sectra.gob.cl/info-territorial/region-del-biobio/) · [Cartografía Gran Concepción 2024](https://experience.arcgis.com/experience/de8ce68d14264d5d9fcae26db42f5fa4) | Extracción de la ficha territorial y localización del visor. Recorte de las capas pendiente. | Identificar los cruces, medir tramos y registrar metros y fecha de referencia. Completar el enlace con documentación de obra. |
| Enlace y cruce receptor | [Municipalidad de Concepción, 9 dic. 2021](https://concepcion.cl/anuncian-trabajos-de-habilitacion-para-obras-de-terminacion-de-puente-bicentenario/) · [Cámara, oficio 28900, 24 nov. 2026](https://www.camara.cl/verdoc.aspx?DESTINOID=300312&prmID=343384&prmTIPO=OFICIO#page=3) | Textos extraídos. La publicación municipal ubica trabajos en Prat–Chacabuco. El oficio solicita antecedentes de operación. | Sustentar la ubicación. Buscar planos o respuesta al oficio para fijar pistas, sentidos y giros. Rotular los movimientos inferidos. |
| Patrones de viaje | [SECTRA, EOD Gran Concepción 2015](https://www.sectra.gob.cl/info-territorial/region-del-biobio/) | Resumen extraído. Datos históricos de escala metropolitana. | Contexto de movilidad. Mantener la demanda local como supuesto si faltan conteos comparables. |
| Aforos por giro y programación | [UOCT/Subtrans, ficha ChileAtiende](https://www.chileatiende.gob.cl/fichas/23628-solicitar-informacion-de-transito) | Ficha localizada. Describe un trámite de cotización. Aforos y plan local sin confirmar en las fuentes consultadas. | Si aparece un registro oficial utilizable, verificar cruce, sentidos, fecha y franja. En su ausencia, usar viajes sintéticos y un plan base de referencia. |
| Capacidad de descarga y colas | Cartografía SECTRA y antecedentes de operación UOCT/MOP | Sin series locales de descarga o colas confirmadas en la revisión. | Estimar almacenamiento con longitud útil y separación efectiva declarada. Parametrizar descarga y etiquetar como supuestos los valores sin medición local. |
| Costos, permisos y responsables | Vialidad MOP, municipio y Mercado Público | Referencias y documentos específicos por localizar mediante búsqueda y extracción. | Sustentar la ficha de terreno. Identificar como pendiente toda atribución o cifra sin documento aplicable. |

### Ingesta y trazabilidad

1. Localizar la publicación por entidad y tramo con Croma. Extraer la página, plano o documento y conservar la URL oficial y la sección utilizada.
2. Registrar para cada dato el emisor, fecha de publicación y período cubierto cuando se conozcan, fecha de consulta, ubicación, unidad y origen: observado, publicado, estimado o supuesto. Documentar recortes, conversiones y valores derivados.
3. Guardar las entradas de cada corrida con su procedencia. Marcar qué valores faltan y aplicar la contingencia del alcance para conservar una comparación reproducible.

## Referencias para otros casos y análisis de terreno

| Capa | Fuente | Uso y límite |
|---|---|---|
| Geometría urbana | [SECTRA territorial](https://www.sectra.gob.cl/info-territorial/region-del-biobio/) · [Importación OSM en SUMO](https://sumo.dlr.de/userdoc/Networks/Import/OpenStreetMap.html) | Red inicial, ortofotos y sentidos. Revisar manualmente pistas, giros y conexiones inferidas. Los semáforos por defecto no son fases verificadas. |
| Vías y obras | [Vialidad MOP](https://mapasvialidad.mop.gob.cl/) · [GEOMOP](https://geomop.mop.gob.cl/descargas/) | Red bajo tuición MOP, puentes y fichas. Confirmar etapa y geometría operativa. |
| Demanda y fases | [Solicitud de información UOCT](https://www.chileatiende.gob.cl/fichas/23628-solicitar-informacion-de-transito) · operador · conteo de terreno | Aforos por giro, fases y colas. UOCT ofrece solicitud de presupuesto. No se verificó entrega inmediata. |
| Patrones de viaje | [Metodologías de SECTRA](https://www.sectra.gob.cl/documentacion-y-herramientas/guias-y-manuales/) · EOD | Contexto de escala y reparto modal. No equivale al aforo de una esquina. |
| Buses de regiones | [DTPR](https://transformacion.dtpr.cl/) | Red Regional opera en Concepción y Valparaíso. DTPR describe un proceso de acceso GTFS/GTFS-RT. No se comprobó descarga inmediata ni ocupación. |
| Concesiones y permisos | Contratos, bases y decretos MOP/DGC, mandante, autoridad local | Determinar área de responsabilidad, quién autoriza y quién opera. El contrato de un caso no prueba el permiso de otro. |
| Costos | [Mercado Público, acta de ejemplo](https://www.mercadopublico.cl/Procurement/Modules/RFB/StepsProcessAward/PreviewAwardAct.aspx?qs=5VjGCJNrsLbtDml0LkSEOYxSCEPOu%2FkKwyisw5Ub2dk%3D) · cotizaciones · mandante | Tomar partidas comparables con fecha, cantidad, unidad e IVA. Separar ingeniería e instalación de operación y mantención. El costo del piloto es una estimación. |

## Croma

Se revisó el [catálogo público](https://api.croma.run/catalog) completo: 470 endpoints, 48 de Chile al momento de la consulta. El subconjunto chileno incluye Poder Judicial (14), SII (8), Red Movilidad (6), CMF (6), LeyChile (3), Contraloría (2), Tribunal Constitucional (2), Dirección del Trabajo (2), SUSESO (2), tribunales tributarios y aduaneros (2) y SII Mapas (1).

- **Red Movilidad** entrega datos operativos de Santiago. Para Costanera se usan los recorridos 405, 405c, 445c, C03 y C33c y la ficha del paradero PC207. Una consulta previa de la ruta 506 devolvió frecuencias por franja y sentido. Las llegadas de bus son estimaciones del momento. Sirven como insumo, con histórico de paso y ocupación pendientes.
- **LeyChile y Contraloría** sirven para rastrear el marco normativo, dictámenes y decretos. En una consulta posterior, Croma recuperó la [Ley 20.958](https://www.bcn.cl/leychile/navegar?idNorma=1095541). Una búsqueda textual por movilidad y Ñuñoa no devolvió resultados, mientras la búsqueda web sí encontró el plan municipal y su promulgación.
- **Búsqueda y extracción web** ayudan a localizar evidencia de instituciones externas. No se identificaron conectores directos chilenos para aforos UOCT, telemetría ASAT, contratos MOP/DGC ni adjudicaciones de ChileCompra.
- El costo de viajar, el costo del piloto y el beneficio social se calculan por separado. Por ejemplo, 1.200 viajes de personas con 3 minutos de ahorro equivalen a 60 horas-persona. Pasadas de vehículos, población y beneficiarios únicos no son equivalentes.

## Calidad de evidencia

Etiquetar cada entrada como **observada**, **importada de una fuente** o **supuesta**. Documentar resolución y fecha. Contrastar el escenario base con las colas y los tiempos observados en el mismo período de los conteos. Si no se dispone de una segunda ventana para validar, declarar esa limitación. [FHWA, recopilación](https://ops.fhwa.dot.gov/publications/fhwahop18036/chapter2.htm) · [FHWA, calibración](https://ops.fhwa.dot.gov/publications/fhwahop18036/chapter5.htm) · [UIT, gemelos de transporte](https://www.itu.int/ITU-T/recommendations/rec.aspx?lang=en&rec=15677)
