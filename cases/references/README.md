# I-data (REMUS) — datos públicos curados, consulta 2026-12-06

## Qué hay
- `tender_comparables.json`: 46 licitaciones ADJUDICADAS de Mercado Público (monto adjudicado, no costo final). Por tipología: semaforización 27, ciclovía 5, señalización/demarcación 4, pista solo bus/corredor 3, cruce peatonal 3, mejoramiento de calle 2, estudio EISTU/diseño 2.
- `nearby_cases.json`: 3 casos (Costanera Center, Mall Vivo Ñuñoa, túneles Manquehue en Las Condes), 12 eventos y 6 efectos reportados, cada uno con URL, cita literal verificada por código contra el texto descargado y fecha de la fuente.
- `social_prices.json`: 10 precios sociales vigentes 2026 (MDSF/SNI), PDF oficial en `raw/mdsf/`.
- `raw/`: descargas (zips de lic-da, JSON de la API, HTML/texto de noticias, PDF y texto de precios sociales). Los CSV extraídos se borraron por tamaño; los zips se conservan.

## Cómo se obtuvo
- Mercado Público: la descarga masiva `https://transparenciachc.blob.core.windows.net/lic-da/<año>-<mes>.zip` y el listado OCDS `api.mercadopublico.cl/APISOCDS/OCDS/listaOCDSAgnoMes/...` se bajan SIN ticket (verificado, HTTP 200). Se filtraron 14 meses de lic-da por palabras clave en el nombre y estado Adjudicada. Cada registro final se confirmó con la API oficial `licitaciones.json?codigo=` (con ticket, <=1 req/s, caché en `raw/mp_api/`; el ticket no se guarda en ningún archivo). El ticket impone el error 10500 si hay peticiones simultáneas.
- Precios sociales: `https://sni.gob.cl/wp-content/uploads/Precios-Sociales-2026.pdf` (31-mar-2026). Las citas de tablas tienen los espacios de columna colapsados.
- Casos: prensa (Diario Financiero, CPI, 24horas, El Mostrador) y ONG (Defensoría Ambiental). Búsqueda web general; sin Firecrawl, Mistral ni Croma.

## Qué no se encontró
- Sin licitaciones de pista adicional/ensanche, cambio de sentido/viraje, mitigación IMIV de megaproyecto ni desvío/faena temporal.
- Sin fuentes citables para Alto Las Condes 2, Hospital Metropolitano/Holanda, Kennedy, Nueva Tajamar ni Andrés Bello como casos separados; sin SEIA/tribunales primarios (solo reportes de prensa/ONG). No hay conteos de observaciones ciudadanas ni reclamos.
- lat/lon no verificados (null).
- VST urbano único (3.338 CLP/h-pax, solo transporte público mayor); no hay valor por propósito ni para auto.
- Santiago, Las Condes y Vitacura aparecen con contratos de mantención, sin obras unitarias comparables.

## Confiabilidad
- Mercado Público/API: alta para el monto adjudicado y la fecha; el alcance real (nº de intersecciones) rara vez es explícito; `quantity` solo cuando el título lo dice (singular).
- Precios sociales MDSF/SNI: oficial, alta.
- Prensa DF/CPI: media-alta (cifras citadas de autoridades o fuentes; el costo del túnel Manquehue es "extraoficial").
- 24horas: media; el mismo texto atribuye el fallo a Corte de Apelaciones y a Corte Suprema.
- ONG/vecinos (Defensoría Ambiental, El Mostrador): declaraciones de parte, no resultados verificados.
