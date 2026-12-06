# Whitelist de organismos públicos chilenos (obras, transporte, vialidad, urbanismo, ambiente, fiscalización y datos)

Fecha de verificación: 2026-12-06. Método: `curl -sI -L --max-time 10` con User-Agent genérico, solo a la portada. No se descargaron archivos.

Criterio de columna **Verificado**:
- `sí`: el host respondió con 2xx/3xx final, o 403 (el host existe y responde).
- `no`: sin respuesta (000), 5xx o no probado. Un `no` no implica que el dominio sea falso; implica que hay que reverificarlo.

Marcas de duda: `[dudoso]` en Notas = dominio, sigla o función no confirmados. Los dominios descartados se listan aparte.

Columna **Login**: `no` = contenido público sin cuenta. `sí` = requiere cuenta.

---

## Ministerio de Obras Públicas (MOP)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Ministerio de Obras Públicas (portal central) | MOP | https://www.mop.gob.cl | licitaciones, normas, noticias, transparencia | no | no | sí | Portada 200 |
| Dirección General de Obras Públicas | DGOP | https://dgop.mop.gob.cl | licitaciones, estudios, manuales técnicos | no | no | sí | |
| Dirección de Vialidad | Vialidad | https://vialidad.mop.gob.cl | licitaciones viales, estudios de proyectos, red vial | no | no | sí | |
| Dirección General de Concesiones | DGC | https://www.concesiones.cl | bases de licitación, informes de avance, tráfico de concesiones | no | no | no | HEAD sin respuesta (000). Dominio conocido; reverificar |
| Dirección de Arquitectura | DARQ | https://d-arq.cl | licitaciones de edificación pública, proyectos | no | no | sí | [dudoso] www.darq.cl responde 301 a d-arq.cl; confirmar dominio |
| Dirección de Obras Hidráulicas | DOH | https://doh.mop.gob.cl | estudios hídricos, embalses, canales, licitaciones | no | no | sí | |
| Dirección de Obras Portuarias | DOP | https://dop.mop.gob.cl | licitaciones portuarias, estudios costeros | no | no | sí | Ver dominios descartados (dop.cl) |
| Dirección de Aeropuertos | DAP (dudoso) | https://www.mop.gob.cl | licitaciones aeroportuarias, estudios | no | no | no | [dudoso] sigla y subdominio no confirmados. dac.mop.gob.cl sin respuesta |
| Dirección de Planeamiento | DIRPLAN (dudoso) | https://www.mop.gob.cl | planes de infraestructura, estudios de planificación | no | no | no | [dudoso] dplan.mop.gob.cl sin respuesta |
| Dirección de Contabilidad y Finanzas | DCyF (dudoso) | https://www.mop.gob.cl | estados financieros, ejecución presupuestaria | no | no | no | [dudoso] sin subdominio confirmado |
| Dirección General de Aguas | DGA | https://dga.mop.gob.cl | catastro de aguas, datos hidrométricos, derechos de aprovechamiento | no | no (posible SNIA, no verificado) | sí | [dudoso] snia.mop.gob.cl no probado |
| Superintendencia de Servicios Sanitarios | SISS | https://www.siss.gob.cl | fiscalización sanitaria, normas de agua potable y alcantarillado, tarifas | no | no | sí | Dependiente del MOP. siss.cl redirige a siss.gob.cl |
| Instituto Nacional de Hidráulica | INH | https://inh.gob.cl | estudios hidráulicos, modelos físicos | no | no | sí | inh.cl redirige a inh.gob.cl |
| Fiscalía del MOP | — | https://fiscalia.mop.gob.cl | resoluciones, sumarios, normativa interna | no | no | sí | Sección alternativa: mop.gob.cl/fiscalia (200) |
| Dirección de Fiscalización | — (dudoso) | https://www.mop.gob.cl | fiscalización de contratos de obra | no | no | no | [dudoso] no confirmada como dirección separada. "Superintendencia" del MOP equivale a SISS |
| Seremis MOP (16 regiones) | Seremi MOP | https://www.mop.gob.cl | resoluciones regionales, licitaciones regionales | no | no | no | [dudoso] patrón de subdominios por región no verificado |

## Ministerio de Transportes y Telecomunicaciones (MTT)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Ministerio de Transportes y Telecomunicaciones | MTT | https://mtt.gob.cl | normas de transporte, políticas, estadísticas | no | no | sí | mtt.cl redirige a mtt.gob.cl |
| Secretaría Ejecutiva de Planificación de Transporte | SECTRA | https://www.sectra.gob.cl | encuestas origen-destino, estudios de transporte, planes maestros | no | no | sí | |
| Unidad Operativa de Control de Tránsito | UOCT | https://www.uoct.cl | estudios de tránsito Santiago, control de tránsito | no | no | sí | [dudoso] uoct.cl redirige a transporteinforma.cl. Confirmar dominio oficial |
| Directorio de Transporte Público Metropolitano | DTPM | https://www.dtpm.cl | GTFS, licitaciones de buses, tarifas | no | sí: https://www.dtpm.cl/index.php/gtfs-vigente (GTFS, URL por búsqueda web, no probada por curl) | sí | |
| Red Movilidad (app y portal oficial) | Red | https://www.red.cl | tarifas, recarga, información de servicios | no | no | sí | Cuentas de usuario requieren login |
| Subsecretaría de Transportes | Subtrans | https://www.subtrans.gob.cl | subsidios de transporte, licitaciones regionales, estadísticas | no | no | sí | |
| Comisión Nacional de Seguridad de Tránsito | CONASET | https://www.conaset.cl | estadísticas de siniestralidad, seguridad vial | no | no | no | HEAD sin respuesta (000). Reverificar |
| Centro de Control y Certificación Vehicular | 3CV (dudoso) | https://www.3cv.cl | certificación y control vehicular | no | no | no | [dudoso] sigla y función no confirmadas. HEAD sin respuesta |
| Programa Nacional de Fiscalización (transporte) | PNF (dudoso) | https://www.mtt.gob.cl | resultados de fiscalización, programas anuales | no | no | no | [dudoso] sin dominio propio confirmado |
| Sistema SEIM (dudoso) | SEIM | https://www.seim.cl | no confirmado | no | no | sí | [dudoso] el dominio responde 200 pero la función en el MTT no está confirmada |
| Instituto IMIV (dudoso) | IMIV | https://www.imiv.cl | no confirmado | no | no | no | [dudoso] sigla y función no confirmadas. HEAD sin respuesta |
| Dirección General de Aeronáutica Civil | DGAC | https://www.dgac.gob.cl | normas aeronáuticas (DAN), estadísticas de tráfico aéreo, concesiones aeroportuarias | no | no | sí | |
| Empresa de los Ferrocarriles del Estado | EFE | https://www.efe.cl | licitaciones, memorias anuales, estadísticas de pasajeros | no | no | sí | Empresa estatal bajo MTT |
| Metro de Santiago | Metro | https://www.metro.cl | informes de sostenibilidad, licitaciones, demanda | no | no | sí | Empresa estatal bajo MTT. metrosantiago.cl no es dominio verificado |

## Ministerio de Defensa (Armada)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Dirección General del Territorio Marítimo y de Marina Mercante | DIRECTEMAR | https://www.directemar.cl | normas marítimas, concesiones marítimas | no | no | sí | Responde 403 a HEAD (host existe) |

## Puertos (empresas estatales)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Empresa Portuaria Valparaíso | EPV | https://www.epv.cl | licitaciones portuarias, estados financieros | no | no | no | HEAD sin respuesta. [dudoso] reverificar |
| Empresa Portuaria San Antonio | EPSA | https://www.epsa.cl | licitaciones portuarias, estados financieros | no | no | no | No probado por curl. [dudoso] |

## Ministerio de Vivienda y Urbanismo (MINVU)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Ministerio de Vivienda y Urbanismo | MINVU | https://www.minvu.gob.cl | OGUC, planes reguladores, programas habitacionales | no | no | sí | minvu.cl redirige a minvu.gob.cl |
| Servicios de Vivienda y Urbanización (16 regiones) | SERVIU | https://www.minvu.gob.cl | licitaciones regionales, programas | no | no | no | [dudoso] serviu.cl redirige a minvu.gob.cl. Subdominios regionales no verificados |
| Secretarías Regionales Ministeriales MINVU | Seremi MINVU | https://www.minvu.gob.cl | planes reguladores regionales, resoluciones | no | no | no | [dudoso] patrón de subdominios no verificado |
| Observatorio Urbano | — | https://observatoriourbano.minvu.gob.cl | indicadores urbanos, estudios | no | no | no | [dudoso] sin respuesta en subdominio probado. observatoriourbano.cl sin respuesta. minvu.gob.cl/observatorio-urbano da 404 |

## Ministerio del Medio Ambiente (MMA)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Ministerio del Medio Ambiente | MMA | https://mma.gob.cl | normas ambientales, planes de descontaminación, estadísticas ambientales | no | no | sí | www.mma.gob.cl sin respuesta; usar mma.gob.cl |

## Servicio de Evaluación Ambiental (SEA)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Servicio de Evaluación Ambiental | SEA | https://www.sea.gob.cl | resoluciones de calificación, pertinencias | no | no | no | HEAD devuelve 500 |
| Sistema de Evaluación de Impacto Ambiental (portal de expedientes) | SEIA | https://seia.sea.gob.cl | expedientes de EIA y DIA, adendas, pertinencias | no | no | no | HEAD devuelve 500 y redirige a sea.gob.cl. [dudoso] reverificar |

## Superintendencia del Medio Ambiente (SMA)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Superintendencia del Medio Ambiente | SMA | https://portal.sma.gob.cl ; https://www.sma.gob.cl | normas de emisión, procedimientos sancionatorios | no | no | sí | sma.gob.cl redirige a portal.sma.gob.cl |
| Sistema Nacional de Información de Fiscalización Ambiental | SNIFA | https://snifa.sma.gob.cl | expedientes sancionatorios, datos abiertos de biodiversidad (prensa, marzo 2026: más de 12 millones de registros) | no | sí, sección de datos abiertos de SNIFA (URL exacta no confirmada) | sí | |

## Gobiernos Regionales y municipalidades (patrón)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Gobiernos Regionales (16 regiones) | GORE | https://www.subdere.gov.cl (directorio) | planes regionales, proyectos FNDR, estrategias regionales | no | no | no | [dudoso] dominio por región no verificado. Consultar SUBDERE |
| Municipalidades (345 comunas) | — | https://www.munistgo.cl (ejemplo: Santiago) | ordenanzas, planes comunales, licitaciones | no | no | no | [dudoso] patrón de dominio no verificado para el resto de comunas |

## Ministerio de Hacienda, Contraloría y organismos de regulación

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Contraloría General de la República | CGR | https://www.contraloria.cl | dictámenes, informes finales de auditoría | no | no | sí | Organismo autónomo |
| Dirección de Compras y Contratación Pública (Mercado Público) | ChileCompra | https://www.chilecompra.gob.cl ; https://www.mercadopublico.cl | licitaciones, órdenes de compra, adjudicaciones | no | sí: https://api.mercadopublico.cl/servicios/v1/publico/ (requiere ticket gratuito; no probada) | sí | [dudoso] URL de API no verificada por curl |
| Dirección de Presupuestos | DIPRES | https://www.dipres.gob.cl | presupuestos, ejecución presupuestaria, informes trimestrales | no | no | sí | |
| Servicio de Impuestos Internos | SII | https://www.sii.cl | normas tributarias, estadísticas de tributación | no | no | sí | |
| Comisión para el Mercado Financiero | CMF | https://www.cmfchile.cl | hechos esenciales, estados financieros de emisores | no | sí: https://api.cmfchile.cl [dudoso] | sí | Organismo autónomo |
| Comisión Nacional de Evaluación y Productividad | CNEP (dudoso) | https://cnep.cl | no confirmado | no | no | sí | [dudoso] la sigla CNEP y la función se asumen. Confirmar |

## Ministerio del Interior, Congreso y Segpres

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Diario Oficial de la República de Chile | — | https://www.diariooficial.interior.gob.cl | publicación de leyes, decretos y normas | no | no | sí | Ministerio del Interior |
| Subsecretaría de Desarrollo Regional y Administrativo | SUBDERE | https://www.subdere.gov.cl | fondos regionales, gobiernos regionales | no | no | sí | |
| Biblioteca del Congreso Nacional | BCN | https://www.bcn.cl | normas, historia legislativa | no | no | sí | Organismo del Congreso |
| LeyChile (servicio de BCN) | — | https://www.leychile.cl | texto consolidado de normas | no | no | sí | |
| Consejo para la Transparencia | CPLT | https://www.consejotransparencia.cl | resoluciones de amparo, normativa de transparencia | no | no | sí | Organismo autónomo |
| Portal de Transparencia del Estado | — | https://www.portaltransparencia.cl | remuneraciones, contratos, presupuestos | no | no | sí | |
| Portal de datos abiertos del Estado | datos.gob.cl | https://datos.gob.cl | datasets abiertos (CKAN) | no | sí: https://datos.gob.cl/api/3/action/package_search [dudoso] | no | Responde 502 (inestable). [dudoso] organismo responsable no confirmado |
| Portal de Gobierno de Chile | — | https://www.gob.cl | directorio de servicios | no | no | sí | |

## Ministerio de Desarrollo Social y Familia (MDSF)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Ministerio de Desarrollo Social y Familia | MDSF | https://www.midesof.gob.cl | normas de evaluación social, fichas, estudios | no | no | sí | ministeriodesarrollosocial.gob.cl redirige a midesof.gob.cl |
| Sistema Nacional de Inversiones | SNI | https://sni.gob.cl | normas de inversión pública, evaluación social de proyectos | no | no | sí | |
| Banco Integrado de Proyectos | BIP | https://bip.ingreso.cl | fichas IDI, códigos BIP, estado de iniciativas | no | sí: CKAN de datos BIP https://bid-ckan.ministeriodesarrollosocial.gob.cl (por búsqueda web, no probada) | no | bip.ingreso.cl sin respuesta (000). [dudoso] acceso sin login a fichas: confirmar |

## Otros organismos (ministerio asignado con duda)

| Organismo | Sigla | Dominio(s) oficial(es) | Tipos de datos útiles | Login | API / datos abiertos | Verificado | Notas |
|---|---|---|---|---|---|---|---|
| Instituto Nacional de Estadísticas | INE | https://www.ine.gob.cl | Censo 2024, estadísticas, indicadores | no | no | sí | Ministerio de Economía (asignación de ministerio por confirmar). ine.cl redirige |
| Ministerio de Salud (DEIS: estadísticas de salud y REM) | MINSAL | https://www.minsal.cl | establecimientos de salud, atenciones de urgencia, REM | no | no | sí | HEAD 2026-12-06: deis.minsal.cl y www.minsal.cl 200. Cubre subdominios |
| Ministerio de Educación (datos abiertos) | MINEDUC | https://datosabiertos.mineduc.cl | directorio de establecimientos, matrícula | no | no | sí | HEAD 2026-12-06: 200. www.mineduc.cl devolvió 403, no se agrega |
| Infraestructura de Datos Espaciales de Chile (geoportal) | IDE Chile | https://www.ide.cl | cartografía base, geoportal | no | no | sí | [dudoso] ministerio responsable no confirmado |
| Consejo de Monumentos Nacionales | CMN | https://www.cmn.gob.cl | resoluciones de monumentos, declaratorias | no | no | no | HEAD sin respuesta (000). Ministerio de las Culturas (por confirmar) |
| Bienes Nacionales | — | https://www.bienes.cl | catastro de terrenos fiscales, concesiones | no | no | no | HEAD sin respuesta (000). Reverificar |

---

## Dominios descartados o no oficiales (no usar)

- `dop.cl`: responde con un sitio de radio, no es la Dirección de Obras Portuarias.
- `puertos.cl`: redirige a una página de venta de dominios, no es oficial.
- `ciudad.cl`: redirige a munistgo.cl (no es dominio de un organismo nacional).
- `metrosantiago.cl`: no es dominio verificado; usar metro.cl.
- `serviu.cl`: redirige a minvu.gob.cl; no es dominio propio de cada SERVIU.
- `darq.cl`: redirige a d-arq.cl; confirmar antes de usar.

## Dudas abiertas

1. Dominios sin respuesta en la verificación (000): DGC (concesiones.cl), CONASET (conaset.cl), 3CV (3cv.cl), CMN (cmn.gob.cl), Bienes Nacionales (bienes.cl), BIP (bip.ingreso.cl), EPV (epv.cl), dominios de Observatorio Urbano, DAP/DIRPLAN/DCyF del MOP.
2. Responden 500 o 502: SEA (sea.gob.cl), SEIA (seia.sea.gob.cl) y datos.gob.cl. Puede ser fallo temporal.
3. Siglas o funciones no confirmadas: SEIM, IMIV, 3CV, PNF, CNEP, Dirección de Fiscalización, Dirección de Aeropuertos (DAP).
4. Patrones regionales no verificados: SERVIU, Seremis MOP y MINVU, GORE, municipalidades.
5. URLs de API sin probar con curl: GTFS de DTPM, API de ChileCompra, API CMF, CKAN de datos.gob.cl y de BIP. Las búsquedas web no confirman que existan ni sus condiciones de uso.
6. Ministerio asignado a INE, IDE Chile, datos.gob.cl y CNEP: no confirmado con fuente oficial.
7. Fuera de la lista pedida, no incluidos aún: Ministerio de Hacienda (hacienda.gob.cl), Empresa Portuaria San Antonio (EPSA, sin probar en detalle), Municipalidades fuera de Santiago y Gobiernos Regionales por región.

---

## Bloque JSON

```json
[
  {"nombre":"Ministerio de Obras Públicas","sigla":"MOP","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["licitaciones","normas","noticias","transparencia"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección General de Obras Públicas","sigla":"DGOP","ministerio":"MOP","dominios":["https://dgop.mop.gob.cl"],"tipos":["licitaciones","estudios","manuales técnicos"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección de Vialidad","sigla":"Vialidad","ministerio":"MOP","dominios":["https://vialidad.mop.gob.cl"],"tipos":["licitaciones viales","estudios de proyectos","red vial"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección General de Concesiones","sigla":"DGC","ministerio":"MOP","dominios":["https://www.concesiones.cl"],"tipos":["bases de licitación","informes de avance","tráfico de concesiones"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD sin respuesta (000); reverificar"},
  {"nombre":"Dirección de Arquitectura","sigla":"DARQ","ministerio":"MOP","dominios":["https://d-arq.cl"],"tipos":["licitaciones de edificación pública","proyectos"],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] www.darq.cl redirige a d-arq.cl"},
  {"nombre":"Dirección de Obras Hidráulicas","sigla":"DOH","ministerio":"MOP","dominios":["https://doh.mop.gob.cl"],"tipos":["estudios hídricos","embalses","licitaciones"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección de Obras Portuarias","sigla":"DOP","ministerio":"MOP","dominios":["https://dop.mop.gob.cl"],"tipos":["licitaciones portuarias","estudios costeros"],"api_url":null,"login":false,"verificado":true,"notas":"dop.cl NO es oficial"},
  {"nombre":"Dirección de Aeropuertos","sigla":"DAP","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["licitaciones aeroportuarias","estudios"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sigla y subdominio no confirmados"},
  {"nombre":"Dirección de Planeamiento","sigla":"DIRPLAN","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["planes de infraestructura","estudios de planificación"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] dplan.mop.gob.cl sin respuesta"},
  {"nombre":"Dirección de Contabilidad y Finanzas","sigla":"DCyF","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["estados financieros","ejecución presupuestaria"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sin subdominio confirmado"},
  {"nombre":"Dirección General de Aguas","sigla":"DGA","ministerio":"MOP","dominios":["https://dga.mop.gob.cl"],"tipos":["catastro de aguas","datos hidrométricos","derechos de aprovechamiento"],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] posible SNIA no probado"},
  {"nombre":"Superintendencia de Servicios Sanitarios","sigla":"SISS","ministerio":"MOP","dominios":["https://www.siss.gob.cl"],"tipos":["fiscalización sanitaria","normas de agua potable","tarifas"],"api_url":null,"login":false,"verificado":true,"notas":"siss.cl redirige a siss.gob.cl"},
  {"nombre":"Instituto Nacional de Hidráulica","sigla":"INH","ministerio":"MOP","dominios":["https://inh.gob.cl"],"tipos":["estudios hidráulicos","modelos físicos"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Fiscalía del MOP","sigla":"Fiscalía MOP","ministerio":"MOP","dominios":["https://fiscalia.mop.gob.cl"],"tipos":["resoluciones","sumarios","normativa interna"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección de Fiscalización","sigla":"","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["fiscalización de contratos de obra"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] no confirmada como dirección separada"},
  {"nombre":"Seremis MOP (16 regiones)","sigla":"Seremi MOP","ministerio":"MOP","dominios":["https://www.mop.gob.cl"],"tipos":["resoluciones regionales","licitaciones regionales"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] patrón de subdominios no verificado"},
  {"nombre":"Ministerio de Transportes y Telecomunicaciones","sigla":"MTT","ministerio":"MTT","dominios":["https://mtt.gob.cl"],"tipos":["normas de transporte","políticas","estadísticas"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Secretaría Ejecutiva de Planificación de Transporte","sigla":"SECTRA","ministerio":"MTT","dominios":["https://www.sectra.gob.cl"],"tipos":["encuestas origen-destino","estudios de transporte","planes maestros"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Unidad Operativa de Control de Tránsito","sigla":"UOCT","ministerio":"MTT","dominios":["https://www.uoct.cl"],"tipos":["estudios de tránsito Santiago","control de tránsito"],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] redirige a transporteinforma.cl"},
  {"nombre":"Directorio de Transporte Público Metropolitano","sigla":"DTPM","ministerio":"MTT","dominios":["https://www.dtpm.cl"],"tipos":["GTFS","licitaciones de buses","tarifas"],"api_url":"https://www.dtpm.cl/index.php/gtfs-vigente","login":false,"verificado":true,"notas":"URL GTFS por búsqueda web, no probada"},
  {"nombre":"Red Movilidad","sigla":"Red","ministerio":"MTT","dominios":["https://www.red.cl"],"tipos":["tarifas","recarga","información de servicios"],"api_url":null,"login":false,"verificado":true,"notas":"cuentas de usuario requieren login"},
  {"nombre":"Subsecretaría de Transportes","sigla":"Subtrans","ministerio":"MTT","dominios":["https://www.subtrans.gob.cl"],"tipos":["subsidios de transporte","licitaciones regionales","estadísticas"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Comisión Nacional de Seguridad de Tránsito","sigla":"CONASET","ministerio":"MTT","dominios":["https://www.conaset.cl"],"tipos":["estadísticas de siniestralidad","seguridad vial"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD sin respuesta (000); reverificar"},
  {"nombre":"Centro de Control y Certificación Vehicular","sigla":"3CV","ministerio":"MTT","dominios":["https://www.3cv.cl"],"tipos":["certificación vehicular"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sigla y función no confirmadas; sin respuesta"},
  {"nombre":"Programa Nacional de Fiscalización (transporte)","sigla":"PNF","ministerio":"MTT","dominios":["https://www.mtt.gob.cl"],"tipos":["resultados de fiscalización","programas anuales"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sin dominio propio confirmado"},
  {"nombre":"Sistema SEIM","sigla":"SEIM","ministerio":"MTT","dominios":["https://www.seim.cl"],"tipos":[],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] función no confirmada"},
  {"nombre":"Instituto IMIV","sigla":"IMIV","ministerio":"MTT","dominios":["https://www.imiv.cl"],"tipos":[],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sigla y función no confirmadas; sin respuesta"},
  {"nombre":"Dirección General de Aeronáutica Civil","sigla":"DGAC","ministerio":"MTT","dominios":["https://www.dgac.gob.cl"],"tipos":["normas aeronáuticas DAN","estadísticas de tráfico aéreo","concesiones aeroportuarias"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Empresa de los Ferrocarriles del Estado","sigla":"EFE","ministerio":"MTT","dominios":["https://www.efe.cl"],"tipos":["licitaciones","memorias anuales","estadísticas de pasajeros"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Metro de Santiago","sigla":"Metro","ministerio":"MTT","dominios":["https://www.metro.cl"],"tipos":["informes de sostenibilidad","licitaciones","demanda"],"api_url":null,"login":false,"verificado":true,"notas":"metrosantiago.cl no verificado"},
  {"nombre":"Dirección General del Territorio Marítimo y de Marina Mercante","sigla":"DIRECTEMAR","ministerio":"Defensa","dominios":["https://www.directemar.cl"],"tipos":["normas marítimas","concesiones marítimas"],"api_url":null,"login":false,"verificado":true,"notas":"responde 403 a HEAD"},
  {"nombre":"Empresa Portuaria Valparaíso","sigla":"EPV","ministerio":"Puertos (empresa estatal)","dominios":["https://www.epv.cl"],"tipos":["licitaciones portuarias","estados financieros"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD sin respuesta"},
  {"nombre":"Empresa Portuaria San Antonio","sigla":"EPSA","ministerio":"Puertos (empresa estatal)","dominios":["https://www.epsa.cl"],"tipos":["licitaciones portuarias","estados financieros"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] no probado por curl"},
  {"nombre":"Ministerio de Vivienda y Urbanismo","sigla":"MINVU","ministerio":"MINVU","dominios":["https://www.minvu.gob.cl"],"tipos":["OGUC","planes reguladores","programas habitacionales"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Servicios de Vivienda y Urbanización (16 regiones)","sigla":"SERVIU","ministerio":"MINVU","dominios":["https://www.minvu.gob.cl"],"tipos":["licitaciones regionales","programas"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] serviu.cl redirige a minvu.gob.cl; subdominios regionales no verificados"},
  {"nombre":"Secretarías Regionales Ministeriales MINVU","sigla":"Seremi MINVU","ministerio":"MINVU","dominios":["https://www.minvu.gob.cl"],"tipos":["planes reguladores regionales","resoluciones"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] patrón no verificado"},
  {"nombre":"Observatorio Urbano","sigla":"","ministerio":"MINVU","dominios":["https://observatoriourbano.minvu.gob.cl"],"tipos":["indicadores urbanos","estudios"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] sin respuesta; minvu.gob.cl/observatorio-urbano da 404"},
  {"nombre":"Ministerio del Medio Ambiente","sigla":"MMA","ministerio":"MMA","dominios":["https://mma.gob.cl"],"tipos":["normas ambientales","planes de descontaminación","estadísticas ambientales"],"api_url":null,"login":false,"verificado":true,"notas":"www.mma.gob.cl sin respuesta"},
  {"nombre":"Servicio de Evaluación Ambiental","sigla":"SEA","ministerio":"MMA","dominios":["https://www.sea.gob.cl"],"tipos":["resoluciones de calificación","pertinencias"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD devuelve 500"},
  {"nombre":"Sistema de Evaluación de Impacto Ambiental (portal de expedientes)","sigla":"SEIA","ministerio":"MMA","dominios":["https://seia.sea.gob.cl"],"tipos":["expedientes EIA y DIA","adendas","pertinencias"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD devuelve 500 y redirige a sea.gob.cl"},
  {"nombre":"Superintendencia del Medio Ambiente","sigla":"SMA","ministerio":"MMA","dominios":["https://portal.sma.gob.cl","https://www.sma.gob.cl"],"tipos":["normas de emisión","procedimientos sancionatorios"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Sistema Nacional de Información de Fiscalización Ambiental","sigla":"SNIFA","ministerio":"MMA","dominios":["https://snifa.sma.gob.cl"],"tipos":["expedientes sancionatorios","datos abiertos de biodiversidad"],"api_url":null,"login":false,"verificado":true,"notas":"sección datos abiertos, URL exacta no confirmada"},
  {"nombre":"Gobiernos Regionales (16 regiones)","sigla":"GORE","ministerio":"Gobiernos Regionales","dominios":["https://www.subdere.gov.cl"],"tipos":["planes regionales","proyectos FNDR","estrategias regionales"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] dominio por región no verificado; directorio vía SUBDERE"},
  {"nombre":"Municipalidades (345 comunas)","sigla":"","ministerio":"Municipalidades","dominios":["https://www.munistgo.cl"],"tipos":["ordenanzas","planes comunales","licitaciones"],"api_url":null,"login":false,"verificado":false,"notas":"[dudoso] patrón no verificado; ejemplo Santiago"},
  {"nombre":"Contraloría General de la República","sigla":"CGR","ministerio":"Contraloría (autónomo)","dominios":["https://www.contraloria.cl"],"tipos":["dictámenes","informes finales de auditoría"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Dirección de Compras y Contratación Pública (Mercado Público)","sigla":"ChileCompra","ministerio":"Hacienda","dominios":["https://www.chilecompra.gob.cl","https://www.mercadopublico.cl"],"tipos":["licitaciones","órdenes de compra","adjudicaciones"],"api_url":"https://api.mercadopublico.cl/servicios/v1/publico/","login":false,"verificado":true,"notas":"API requiere ticket gratuito; URL no probada"},
  {"nombre":"Dirección de Presupuestos","sigla":"DIPRES","ministerio":"Hacienda","dominios":["https://www.dipres.gob.cl"],"tipos":["presupuestos","ejecución presupuestaria","informes trimestrales"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Servicio de Impuestos Internos","sigla":"SII","ministerio":"Hacienda","dominios":["https://www.sii.cl"],"tipos":["normas tributarias","estadísticas de tributación"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Comisión para el Mercado Financiero","sigla":"CMF","ministerio":"Hacienda","dominios":["https://www.cmfchile.cl"],"tipos":["hechos esenciales","estados financieros de emisores"],"api_url":"https://api.cmfchile.cl","login":false,"verificado":true,"notas":"[dudoso] API no probada; organismo autónomo"},
  {"nombre":"Comisión Nacional de Evaluación y Productividad","sigla":"CNEP","ministerio":"Hacienda","dominios":["https://cnep.cl"],"tipos":[],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] sigla y función asumidas"},
  {"nombre":"Diario Oficial de la República de Chile","sigla":"","ministerio":"Interior","dominios":["https://www.diariooficial.interior.gob.cl"],"tipos":["leyes","decretos","normas"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Subsecretaría de Desarrollo Regional y Administrativo","sigla":"SUBDERE","ministerio":"Interior","dominios":["https://www.subdere.gov.cl"],"tipos":["fondos regionales","gobiernos regionales"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Biblioteca del Congreso Nacional","sigla":"BCN","ministerio":"Congreso Nacional","dominios":["https://www.bcn.cl"],"tipos":["normas","historia legislativa"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"LeyChile","sigla":"","ministerio":"Congreso Nacional (BCN)","dominios":["https://www.leychile.cl"],"tipos":["texto consolidado de normas"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Consejo para la Transparencia","sigla":"CPLT","ministerio":"Autónomo","dominios":["https://www.consejotransparencia.cl"],"tipos":["amparos","normativa de transparencia"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Portal de Transparencia del Estado","sigla":"","ministerio":"Autónomo (CPLT)","dominios":["https://www.portaltransparencia.cl"],"tipos":["remuneraciones","contratos","presupuestos"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Portal de datos abiertos del Estado","sigla":"datos.gob.cl","ministerio":"[dudoso] por confirmar","dominios":["https://datos.gob.cl"],"tipos":["datasets abiertos"],"api_url":"https://datos.gob.cl/api/3/action/package_search","login":false,"verificado":false,"notas":"responde 502; API CKAN no probada"},
  {"nombre":"Portal de Gobierno de Chile","sigla":"","ministerio":"Segpres (por confirmar)","dominios":["https://www.gob.cl"],"tipos":["directorio de servicios"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Ministerio de Desarrollo Social y Familia","sigla":"MDSF","ministerio":"Desarrollo Social","dominios":["https://www.midesof.gob.cl"],"tipos":["normas de evaluación social","fichas","estudios"],"api_url":null,"login":false,"verificado":true,"notas":"ministeriodesarrollosocial.gob.cl redirige a midesof.gob.cl"},
  {"nombre":"Sistema Nacional de Inversiones","sigla":"SNI","ministerio":"Desarrollo Social","dominios":["https://sni.gob.cl"],"tipos":["normas de inversión pública","evaluación social"],"api_url":null,"login":false,"verificado":true,"notas":""},
  {"nombre":"Banco Integrado de Proyectos","sigla":"BIP","ministerio":"Desarrollo Social","dominios":["https://bip.ingreso.cl"],"tipos":["fichas IDI","códigos BIP","estado de iniciativas"],"api_url":"https://bid-ckan.ministeriodesarrollosocial.gob.cl","login":false,"verificado":false,"notas":"bip.ingreso.cl sin respuesta; CKAN por búsqueda web; acceso sin login por confirmar"},
  {"nombre":"Instituto Nacional de Estadísticas","sigla":"INE","ministerio":"Economía (por confirmar)","dominios":["https://www.ine.gob.cl"],"tipos":["Censo 2024","estadísticas","indicadores"],"api_url":null,"login":false,"verificado":true,"notas":"ine.cl redirige"},
  {"nombre":"Ministerio de Salud (DEIS: estadísticas de salud y REM)","sigla":"MINSAL","ministerio":"Salud","dominios":["https://www.minsal.cl"],"tipos":["establecimientos de salud","atenciones de urgencia","REM"],"api_url":null,"login":false,"verificado":true,"notas":"HEAD 2026-12-06 en deis.minsal.cl y www.minsal.cl"},
  {"nombre":"Ministerio de Educación (datos abiertos)","sigla":"MINEDUC","ministerio":"Educación","dominios":["https://datosabiertos.mineduc.cl"],"tipos":["directorio de establecimientos","matrícula"],"api_url":null,"login":false,"verificado":true,"notas":"HEAD 2026-12-06; www.mineduc.cl devolvió 403"},
  {"nombre":"Infraestructura de Datos Espaciales de Chile","sigla":"IDE Chile","ministerio":"[dudoso] por confirmar","dominios":["https://www.ide.cl"],"tipos":["cartografía base","geoportal"],"api_url":null,"login":false,"verificado":true,"notas":"[dudoso] ministerio responsable no confirmado"},
  {"nombre":"Consejo de Monumentos Nacionales","sigla":"CMN","ministerio":"Culturas (por confirmar)","dominios":["https://www.cmn.gob.cl"],"tipos":["resoluciones de monumentos","declaratorias"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD sin respuesta (000)"},
  {"nombre":"Bienes Nacionales","sigla":"","ministerio":"Bienes Nacionales","dominios":["https://www.bienes.cl"],"tipos":["catastro de terrenos fiscales","concesiones"],"api_url":null,"login":false,"verificado":false,"notas":"HEAD sin respuesta (000); reverificar"}
]
```
