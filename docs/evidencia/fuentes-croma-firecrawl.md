# Fuentes de Croma y Firecrawl

> Índice generado del repo (`backend/data/fuentes_firecrawl.json`, `cases/cache/*.json`, `croma_adapter.py`, `cases/references/README.md`). Todas con estatus `publicado` salvo nota.

## Índice
- [Croma: endpoints](#croma-endpoints)
- [Croma: URLs oficiales citadas en caché](#croma-urls-oficiales-citadas-en-caché)
- [Firecrawl: catálogo de fuentes](#firecrawl-catálogo-de-fuentes)

## Croma: endpoints

Base: `https://api.croma.run` (POST)

| Endpoint | URL |
|---|---|
| `/cl/cmf/regulations-search/v1` | https://api.croma.run/cl/cmf/regulations-search/v1 |
| `/cl/contraloria-cl/dictamenes-search/v1` | https://api.croma.run/cl/contraloria-cl/dictamenes-search/v1 |
| `/cl/leychile/norm/v1` | https://api.croma.run/cl/leychile/norm/v1 |
| `/cl/leychile/norms-search/v1` | https://api.croma.run/cl/leychile/norms-search/v1 |
| `/cl/red-movilidad/route/v1` | https://api.croma.run/cl/red-movilidad/route/v1 |
| `/cl/red-movilidad/stop/v1` | https://api.croma.run/cl/red-movilidad/stop/v1 |
| `/cl/red-movilidad/stops-search/v1` | https://api.croma.run/cl/red-movilidad/stops-search/v1 |

## Croma: URLs oficiales citadas en caché

| Organismo vía Croma | URL | Caché |
|---|---|---|
| Contraloría General de la República | https://www.contraloria.cl/ | `croma_legal_cmf.json` |
| BCN LeyChile | https://www.bcn.cl/leychile/navegar?idNorma=1095541 | `costanera_holanda_hospital_croma.json` |
| CMF | https://www.cmfchile.cl/ | `costanera_holanda_hospital_croma.json` |
| Contraloría General de la República | https://www.contraloria.cl/pdfbuscador/dictamenes/021269N09/html | `costanera_holanda_hospital_croma.json` |
| Contraloría General de la República | https://www.contraloria.cl/pdfbuscador/dictamenes/022426N12/html | `costanera_holanda_hospital_croma.json` |
| Contraloría General de la República | https://www.contraloria.cl/pdfbuscador/dictamenes/D315N26/html | `costanera_holanda_hospital_croma.json` |
| Contraloría General de la República | https://www.contraloria.cl/pdfbuscador/dictamenes/E111407N25/html | `costanera_holanda_hospital_croma.json` |
| Red Movilidad | https://www.red.cl/ | `croma_red_geometries.json` |
| Red Movilidad | https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido=405 | `costanera_holanda_hospital_croma.json` |
| Red Movilidad | https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido=405c | `costanera_holanda_hospital_croma.json` |
| Red Movilidad | https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido=445c | `costanera_holanda_hospital_croma.json` |
| Red Movilidad | https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PC207 | `croma_stop_pc207.json` |
| Red Movilidad | https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PB416 | `el_cortijo_patagonica_croma.json` |
| Red Movilidad | https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PC1227 | `costanera_nueva_tajamar_croma.json` |
| Red Movilidad | https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PC1329 | `costanera_holanda_hospital_croma.json` |

## Firecrawl: catálogo de fuentes

Versión 1, verificado el 2026-12-06. Fuentes que Firecrawl puede leer, por necesidad. Cada dominio debe pertenecer a un organismo verificado de organismos.json (se comprueba al cargar). Las semillas se verificaron con HEAD/GET 200. `croma_prefijos` lista los endpoints de Croma que cubren la necesidad: Firecrawl solo entra después de que Croma respondió vacío o con error. Sin prefijos, Croma no cubre la necesidad (catálogo público revisado 2026-12-06).

| Necesidad | Fuente | Dominios | Semillas (URL) | Croma cubre |
|---|---|---|---|---|
| aire | **SINCA (MMA): calidad del aire** (`sinca-aire`) | mma.gob.cl | https://sinca.mma.gob.cl/ | — |
| censo | **INE: Censo de Población y Vivienda** (`ine-censo`) | ine.gob.cl | https://censo2024.ine.gob.cl<br>https://www.ine.gob.cl/estadisticas/sociales/censos-de-poblacion-y-vivienda<br>https://www.ine.gob.cl/herramientas/portal-de-mapas/geodatos-abiertos | — |
| educacion | **MINEDUC: datos abiertos** (`mineduc-datos`) | datosabiertos.mineduc.cl | https://datosabiertos.mineduc.cl/<br>https://datosabiertos.mineduc.cl/directorio-de-establecimientos-educacionales/ | — |
| normativa | **Contraloría General** (`contraloria`) | contraloria.cl | https://www.contraloria.cl/ | `/cl/contraloria-cl/` |
| normativa | **LeyChile (BCN)** (`leychile`) | bcn.cl | https://www.bcn.cl/leychile | `/cl/leychile/` |
| salud | **MINSAL / DEIS: establecimientos y atenciones** (`deis-salud`) | minsal.cl | https://deis.minsal.cl/ | — |
| transporte | **DTPM** (`dtpm`) | dtpm.cl | https://www.dtpm.cl/ | `/cl/red-movilidad/` |
| transporte | **Metro de Santiago** (`metro`) | metro.cl | https://www.metro.cl/ | `/cl/red-movilidad/` |
| transporte | **Red Movilidad (paraderos, recorridos)** (`red-movilidad`) | red.cl | https://www.red.cl/ | `/cl/red-movilidad/` |
