# Fuentes de datos y límites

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

- **Red Movilidad** entrega datos operativos de Santiago. La consulta de la ruta 506 devolvió frecuencias por franja y sentido. Las llegadas de bus son estimaciones del momento. Sirven como insumo, con histórico de paso y ocupación pendientes.
- **LeyChile y Contraloría** sirven para rastrear el marco normativo, dictámenes y decretos. En una consulta posterior, Croma recuperó la [Ley 20.958](https://www.bcn.cl/leychile/navegar?idNorma=1095541). Una búsqueda textual por movilidad y Ñuñoa no devolvió resultados, mientras la búsqueda web sí encontró el plan municipal y su promulgación.
- **Búsqueda y extracción web** ayudan a localizar evidencia de instituciones externas. No se identificaron conectores directos chilenos para aforos UOCT, telemetría ASAT, contratos MOP/DGC ni adjudicaciones de ChileCompra.
- El costo de viajar, el costo del piloto y el beneficio social se calculan por separado. Por ejemplo, 1.200 viajes de personas con 3 minutos de ahorro equivalen a 60 horas-persona. Pasadas de vehículos, población y beneficiarios únicos no son equivalentes.

## Calidad de evidencia

Etiquetar cada entrada como **observada**, **importada de una fuente** o **supuesta**. Documentar resolución y fecha. Contrastar el escenario base con las colas y los tiempos observados en el mismo período de los conteos. Si no se dispone de una segunda ventana para validar, declarar esa limitación. [FHWA, recopilación](https://ops.fhwa.dot.gov/publications/fhwahop18036/chapter2.htm) · [FHWA, calibración](https://ops.fhwa.dot.gov/publications/fhwahop18036/chapter5.htm) · [UIT, gemelos de transporte](https://www.itu.int/ITU-T/recommendations/rec.aspx?lang=en&rec=15677)
