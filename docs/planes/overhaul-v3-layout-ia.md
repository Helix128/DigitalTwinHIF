# Plan overhaul v3 — layout para usuario no técnico, flujo fluido, IA al frente

Estado: PLAN (nada implementado aún). Fecha: 2026-12-05. Sin commit/push hasta verificación del usuario.

## 0. Pedido (literal resumido)
1. Overhaul masivo con subagentes 5.5 (Opus/Sonnet 5.5) usando principios reales de diseño y layout. Eliminar "láminas una tras otra" (se ve AI-like, poco homogéneo/homodiegético).
2. Pulir visualización: más precisión; flujo de vehículos "fluido".
3. DESPUÉS: descargar rama de rodoxio, ver qué falta.
4. Reconstruir layout: hoy parece herramienta de programador. Debe ser cómodo para persona sin experiencia técnica.
5. Investigar flujo de persona común y corriente.
6. Proponer IA más al frente. Regla de modelos:
   - Inkling 2 Mini SIEMPRE que la tarea sea de texto.
   - Mistral SOLO multimodal (leer PDF/imagen/otros archivos) → su salida (texto OCR) se pasa a Inkling.

## 1. Restricciones que NO se pierden
- MapLibre 6: `setWorkerUrl(...?url)` y contenedor `style={{position:"absolute",inset:0}}` inline.
- Track 02: badges observado/publicado/estimado/supuesto; balance `completados + pendientes == solicitados` visible; confirmación humana del borrador IA; marcador PC207; fallback offline.
- `scripts/smoke_browser.mjs` (o actualizarlo si cambian textos): 1 combobox; `detail.name` texto exacto 1 vez; botón "Simular propuesta por defecto"; `[aria-label="Demora en horas-persona"]` con 3 cifras es-CL + "Supuesto de ocupación"; 2 `role=status` con "solicitados" y "✓ cuadra"; botones "Exportar Executive Brief" y ".md"; canvas > 0; 0 errores consola.
- AGENTS.md: Clean Architecture backend (`uv run pytest` verde incl. test_architecture_boundaries); IA nunca calcula métricas viales ni financieras.
- Cierre: usuario corre `./scripts/verify_e2e.sh` + `node scripts/smoke_browser.mjs` + revisión visual.

## 2. Diagnóstico actual
- App = columna de 5 secciones (láminas) apiladas + stepper lateral. Lectura tipo documento/scroll largo, no espacio de trabajo.
- Vocabulario técnico expuesto (tramo, spillback, veh-min, VPN, capas, Croma, Mistral).
- Timeline = slider de pasos discretos; colores de tramo saltan entre frames, sin interpolación ni movimiento.
- Backend: `LLM_PROVIDER=mistral` por defecto; Inkling adapter ya hace OCR Mistral → Inkling, pero solo si `llm_provider=="inkling"` o sin key Mistral.

## 3. Fase A — Investigación (subagentes Sonnet 5.5, paralelo, solo lectura)
- R1 Usuario común: cómo una persona no técnica (analista comercial/municipal, administrador de edificio, vecino) evalúa un cambio vial: preguntas que se hace ("¿mejora o empeora?", "¿cuánto?", "¿a quién afecta?", "¿cuánto cuesta esperar?"), orden mental, vocabulario. Salida: journey + glosario técnico→simple.
- R2 Layout real: map-first workspaces (Google Maps, Felt, Citymapper, Strava, Windy, Mapbox Studio), master-detail, progressive disclosure, Gestalt, grid 12 col, ley de Fitts/Hick, F-pattern, zona de acción primaria. Antipatrones "stack de cards AI".
- R3 IA al frente: patrones copilot (input lenguaje natural como entrada primaria, explicaciones inline, sugerencias accionables, confirmación humana, citas de origen). Revisar endpoints existentes.
- R4 Flujo fluido MapLibre 6: interpolación entre `TimelinePoint` con rAF y playback; `line-gradient` + `line-progress` (requiere `lineMetrics:true`); animación `line-dasharray` por offset; puntos/partículas a lo largo de LineString (muestreo por longitud, densidad ∝ cola/throughput); `prefers-reduced-motion`; rendimiento (setData throttled vs feature-state).

## 4. Fase B — Nuevo layout ("Mesa de trabajo", una sola superficie)
Principio: UNA escena homogénea. El mapa es el escenario; todo lo demás orbita en paneles del mismo sistema (misma retícula, mismo borde, misma tipografía). Nada de secciones apiladas con título grande.

Estructura desktop (≥1024):
```
┌ Barra superior: marca · selector caso (combobox único) · Exportar Executive Brief | .md ┐
├──────────────┬─────────────────────────────────────────┬────────────────┤
│ PANEL TAREA  │  ESCENARIO (mapa Base | Propuesta)       │ PANEL RESPUESTA│
│ (izq 22rem)  │  conmutador: Lado a lado / Antes-Después │ (der 24rem)    │
│ 1 ¿Qué       │  slider de comparación                   │ Veredicto en   │
│   quieres    │  reproductor de tiempo ▶ fluido          │ 1 frase simple │
│   probar?    │                                          │ 3 cifras clave │
│  [IA input]  │                                          │ balance ✓      │
│ 2 Simular    │                                          │ pestañas:      │
│ 3 Ver        │                                          │ Detalle·Costo· │
│   respuesta  │                                          │ Evidencia      │
└──────────────┴─────────────────────────────────────────┴────────────────┘
```
- Móvil/tablet: mapa arriba (55dvh), hoja inferior (bottom sheet) con pestañas Tarea / Respuesta.
- Panel tarea en lenguaje simple: "¿Qué quieres probar?" con caja de texto IA (Inkling) + "Adjuntar documento (PDF)" (Mistral OCR→Inkling) + atajo "Usar propuesta del caso" = botón "Simular propuesta por defecto" (texto exacto se mantiene).
- Panel respuesta: veredicto humano ("Con la propuesta, la demora baja 18 %"), luego cifras con badge de procedencia, balance `role=status` ×2, tabla horas-persona (aria-label intacto), detalle técnico plegado ("Ver detalle técnico").
- Costo (VPN) y Evidencia (Croma) = pestañas del panel respuesta, no láminas.
- Glosario: tramo→"calle/tramo", spillback→"la fila llega a la esquina anterior", veh-min→"minutos perdidos (vehículos)", VPN→"costo de esperar", Croma→"Fuentes públicas", Mistral/Inkling→"Asistente IA".
- Tooltips HelpTip solo donde hay término técnico inevitable.
- Tokens/estética de DESIGN.md se conservan (OKLCH, Barlow); se actualiza DESIGN.md al final.

## 5. Fase C — Visualización fluida y precisa
- Reproductor: ▶/⏸, velocidad 1×/2×/4×, scrub continuo (tiempo float, no índice).
- Interpolar colas por tramo entre puntos vecinos (lerp) → color/ancho continuo.
- Flujo: partículas (puntos) que avanzan por cada tramo; velocidad ∝ (1 − ocupación); densidad ∝ cola; rojo cuando spillback. Implementación: fuente GeoJSON de puntos actualizada por rAF a ≤30 fps, o `line-dasharray` animado como fallback barato.
- Colas dibujadas como "relleno" desde la línea de detención hacia atrás (line-gradient con line-progress) = largo real de la fila.
- Reduced motion: sin partículas, solo color.
- Mantener hover gemelo, códigos T1…Tn, PC207, popups.

## 6. Fase D — Backend IA (regla Inkling/Mistral)
- `settings.llm_provider` default → `"inkling"`; selección: Inkling si hay `INKLING_API_KEY`; Mistral texto solo como respaldo si no hay key Inkling.
- Archivos: siempre Mistral OCR → texto → Inkling (ya existe en `inkling_adapter.py`).
- Alias endpoint `/api/ai/draft-proposal` (mantener `/api/mistral/draft-proposal` por compatibilidad).
- `.env.example`: `LLM_PROVIDER=inkling`.
- Tests pytest para selección de proveedor.
- Propuestas IA adicionales (planteadas, implementar solo las seguras):
  1. Entrada principal en lenguaje natural ("¿Qué quieres probar?") → borrador → confirmación humana → simular. [implementar en layout]
  2. "Explícamelo simple": Inkling redacta veredicto en lenguaje llano usando SOLO cifras del modelo; validador rechaza números no presentes en el input. [proponer; implementar si alcanza]
  3. Preguntas sobre el resultado (chat acotado al JSON de comparación). [proponer]
  4. Borrador del Executive Brief en prosa por Inkling, cifras insertadas por plantilla. [proponer]
  5. Lectura de documentos (PDF/imagen de estudio vial, ordenanza) con Mistral OCR → resumen y extracción por Inkling, citando página. [proponer]

## 6b. Fase F — Proyectos en vez de casos fijos (sugerencia usuario, 2026-12-05)
Hoy: `cases/*.json` versionados, repositorio solo lectura (`JsonCaseRepository.list_case_ids/get_case`).
Propuesta:
- Dominio: `Project` = caso base (red + demanda + fuentes) + propuestas guardadas + corridas (ComparisonResult) + VPN + evidencia Croma + borradores IA, con fecha y autor.
- Casos actuales = proyectos "plantilla" de solo lectura (se duplican, nunca se editan). Así no se tocan `cases/**` ni se rompen tests/smoke.
- Puerto `ProjectRepository` (application) + adaptador JSON en `projects/` (gitignored) o SQLite; CRUD `/api/projects`.
- Crear proyecto: (a) duplicar plantilla; (b) desde documento: PDF → Mistral OCR → Inkling propone red/demanda borrador → validación contra esquema + confirmación humana (todo marcado `supuesto` hasta verificar); (c) desde mapa: elegir intersecciones OSM (fase posterior).
- UI: selector de caso → "Proyecto" con lista + "Nuevo proyecto"; historial de propuestas probadas dentro del proyecto.
- Smoke: mantener 1 combobox (selector de proyecto) y nombres exactos de las plantillas.
- Riesgo: crear red vial desde cero es lo caro; empezar por duplicar + guardar propuestas/corridas.

### Precisiones del usuario (2026-12-05)
- Tres tipos: **Plantillas** (esqueletos reutilizables), **Demos** (proyectos precargados, solo lectura, duplicables) y **Proyectos** del usuario.
- Creación asistida por IA: (1) leer documentos del proyecto (PDF/imagen → Mistral OCR → Inkling extrae accesos, pistas, fases, demanda, mitigaciones exigidas, con cita de página); (2) refinar/mejorar con IA (Inkling propone ajustes; humano confirma; simulador calcula).
- Demos con actas/documentos REALES descargables. Hallazgo (verificado en catálogo Croma, 470 endpoints): Croma NO tiene MOP, SEA/e-SEIA, IMIV/SEIM, Mercado Público ni SECTRA. Sí: Red Movilidad, SII mapas (predios/avalúo), LeyChile, Contraloría, CMF.
- Fuentes fuera de Croma: concesiones.mop.gob.cl (bases PDF sin login), firma.sea.gob.cl (anexos EIA/DIA, a verificar), Diario Oficial. Costanera: DIA "Modificación al Proyecto Costanera Center" (RCA 537/2001; SEREMI ORD 3863/2003) — texto completo tras paywall en vLex, buscar PDF en seia.sea.gob.cl; obras de mitigación Holanda/Hospital Metropolitano exigidas por EISTU (DF 2021-09-04, publicado). EISTU original no localizado.
- Requiere: adaptador `DocumentSourcePort` (descarga + caché + metadatos fecha/URL/organismo, status `publicado`). ("mopa" = Croma, aclarado por el usuario; Croma vía API REST, sin MCP en esta sesión.)
- Orden sugerido: (a) modelo Project + demos actuales como Demos; (b) guardar propuestas/corridas; (c) asistente "Nuevo proyecto desde documento"; (d) descarga de actas reales por fuente.

### Onboarding y sugerencias (usuario, 2026-12-05)
- Sugerencias de "¿Qué quieres probar?" contextuales al proyecto activo, generadas por Inkling (`POST /api/ai/suggestions`) usando nombres reales de calles/accesos/intersecciones del grafo + alertas de la última corrida; validadas (deben citar ids/nombres existentes); respaldo determinista desde el grafo sin key o offline.
- Onboarding de creación con 2 flujos:
  1. **"Ya tengo un proyecto"**: subir documentos/URL oficial → Mistral lee → Inkling prellena nombre, ubicación, accesos, mitigaciones (con cita) → usuario revisa/corrige → crear.
  2. **"Quiero planificar"**: elegir ubicación (mapa/buscador) + tipo (acceso comercial, intersección, corredor) + objetivo en texto → Inkling propone plan inicial → crear.
- Ubicación obligatoria (lat/lon + dirección). Si no hay red simulable cerca, el proyecto usa la plantilla más parecida y lo declara ("red de plantilla, supuesto"); construir red real desde OSM queda como fase posterior.

### Fase G — Zonas bajo demanda con caché compartida (usuario, 2026-12-06)
Reemplaza "mostrar zonas soportadas precalculadas" (inviable: obligaría a barrer todo Chile).
- Usuario elige punto en Chile → "Preparar esta zona" → backend descarga datos abiertos del área (OSM vía Overpass API: vías, pistas, semáforos, paraderos; sin LLM ni scraping con navegador) y genera red simulable borrador (capacidades derivadas = `supuesto`; demanda de plantilla = `supuesto`).
- Caché compartida por zona (todos los usuarios): si otro busca Iquique y ya existe y no venció, se reutiliza. TTL configurable (30 días), botón "Actualizar zona", marca de vencida.
- Zona generada = caso `area:<id>` legible por el simulador y por proyectos.
- Fuera de Chile bloqueado (polígono de Chile, front y back).
- Onboarding a pantalla casi completa, mapa grande, buscador sobre el mapa.
- **Índice OSM local (2026-12-06, aprobado por usuario):** los espejos públicos de Overpass fallan seguido (overpass-api.de solo IPv6 aquí, mail.ru 504, private.coffee HTML 200). Se descarga el extracto Geofabrik de Chile (`backend/data/osm/chile-latest.osm.pbf`, verificado con md5) y se construye un índice SQLite + R*Tree (`chile.sqlite`) con solo vías vehiculares, semáforos, paraderos y equipamientos grandes. `OverpassAreaSource` usa el índice si existe y cubre el punto; si no, Overpass. La fecha de los datos de la zona pasa a ser la del extracto (timestamp de replicación OSM), no la de la consulta. Ambos archivos quedan fuera de git.
  - Construir/actualizar: `cd backend && uv sync --extra osm && uv run python -m digital_twin.infrastructure.areas.osm_index_builder data/osm/chile-latest.osm.pbf data/osm/chile.sqlite`.
  - Igual que la consulta Overpass actual, los equipamientos mapeados como relación (multipolígono) no entran.

### Fase H — Inkling como agente de datos con herramientas seguras (usuario, 2026-12-06)
- Verificado: Inkling 2 Mini soporta tool calling (prueba real HTTP 200, finish_reason tool_calls). json_schema no probado.
- Croma: 48 endpoints Chile (Red Movilidad, SII Mapas, SII, LeyChile, Contraloría, CMF, PJud, TC, DT, SUSESO, TTA) + globales `/global/web-search/v1`, `/global/extract/*`, `/global/research/v1`. Límite 100 req/24 h por endpoint → caché obligatoria. MCP oficial de Croma no confirmado.
- Diseño: el backend expone a Inkling un registro de herramientas (estilo MCP, pero dentro del backend): `croma_call(endpoint en allowlist, params)`, `overpass_area(...)`, `fetch_document(url en whitelist de organismos)`, `read_document(doc_id)` (Mistral OCR), `search_official(query, organismo)` (Croma web-search restringido a dominios whitelist). Bucle agente con presupuesto (máx pasos, máx llamadas por endpoint, timeout), solo lectura, sin URLs fuera de whitelist, todo registrado (traza visible "Qué consultó la IA").
- Whitelist/database de organismos: `docs/planes/whitelist-organismos.md` → `backend/data/organismos.json` (dominios oficiales por organismo, tipos de documento).
- Resultado: paquete de evidencia por proyecto (fuente, fecha, URL, status) que alimenta calibración de supuestos.

## 7. Fase E — Rama de rodoxio (después del overhaul)
- `git fetch origin` (no destructivo), `git branch -a`, identificar rama rodoxio/rodolfo.
- `git log main..origin/<rama>` y `git diff main...origin/<rama> --stat` → lista de lo que trae y lo que falta.
- NO mergear sin permiso; reportar conflictos previstos con el overhaul.

### Resultado Fase E (2026-12-05)
- `origin/rodoxio` = 1 commit `f78da1b` "optimizador semafórico sin traslado de colas" (Rodolfo): dominio `OptimizationConstraints/OptimizationResult`, puerto `SignalOptimizerPort`, `OptimizeSignalPlanUseCase`, helper `build_comparison_result()`, `infrastructure/optimization/constrained_signal_optimizer.py` (598 líneas), `POST /api/simulate/optimize`, 168 líneas de tests. En worktree aislado: 57 passed.
- Merge de commits main↔rodoxio: limpio. Con el trabajo sin commitear solo se solapan `interfaces/http/app.py` y `dependencies.py` (imports + 1 ruta; conflicto trivial esperado).
- Falta: (1) integrar al frontend: botón "Buscar el mejor plan de semáforos" en panel Tarea → muestra plan óptimo, `feasible`, y lo simula/compara; caso infactible explicado en simple ("ningún reparto de verdes evita que la fila se devuelva: límite físico del tramo"); (2) guardar resultado como propuesta del proyecto (origin "optimizador"); (3) Executive Brief con el plan optimizado; (4) Inkling puede explicar el plan óptimo en simple (sin calcular).
- No se mergeó: espera aprobación del usuario.

## 8. Orquestación subagentes
- A: 4 Sonnet 5.5 investigación (paralelo).
- B: Opus 5.5 builder layout (App.tsx, paneles nuevos en `presentation/workspace/`, index.css).
- C: Opus 5.5 builder mapa fluido (ScenarioMap, ComparisonMap, mapData, nuevo `useFlowPlayback`). Archivos disjuntos de B.
- D: Sonnet 5.5 backend IA + tests.
- Revisor Opus 5.5 independiente (impeccable critique + smoke) → ronda de arreglos.
- Documentador: actualiza DESIGN.md / PRODUCT.md.

### Resultado revisión independiente (Sonnet 5.5, solo lectura, 2026-12-06)
13 hallazgos (9 medios, 4 bajos/menores). Corregidos:
- Citas: texto sin cifras ya no sale `publicado` si no aparece en la página; cifras comparadas con su decimal (`1,5` ≠ `15`, `exact_numbers_in`); etiqueta OSM enviada por el cliente ya no basta para `publicado`.
- Agente de datos: ítem sin `status` explícito queda `supuesto` (antes `publicado`); enteros 0 aceptados y sin truncado silencioso.
- Explicación: "la fila llega a la esquina anterior" solo con alerta real (`spillback_worsened`/`is_transversal`), no cuando el simulador descarta por subir la demora; el validador rechaza titulares que contradicen el signo.
- HTTP: `refresh` de zona inexistente → 404; `case_id` con rutas (`../`) rechazado; cupo común por IP (40/min, `AI_RATE_LIMIT_PER_MIN`) en endpoints de IA, documentos, evidencia y construcción de zonas; `max_length` en textos y listas; PDF de borrador con tope 25 MB; CORS limitado a localhost + `CORS_ORIGINS`; regex de ids con `\Z`; `/suggestions` devuelve 502 (no 500) ante fallo externo.
- Frontend: zona en caché solo si el punto está a menos de medio radio y no vencida (mismo criterio que backend); build anterior abortado sin congelar el progreso del nuevo.
No corregidos (anotados): cupo Croma no atómico entre corridas concurrentes (margen 90/100); `save_run`/`save_proposal` guardan métricas enviadas por el cliente sin recalcular; flag `busy` con corridas concurrentes de la misma clave; el extracto/título de ítems del agente no se verifica contra la salida de la herramienta. Descartado: `source:"manual"` en calibración (la UI no permite editar el valor sugerido).

## 9. Verificación
- `pnpm tsc --noEmit`, `pnpm build` (origen API por defecto), `sh .../impeccable detect`, `node scripts/smoke_browser.mjs` (3 casos, 0 errores), `cd backend && uv run pytest`.
- Sin overflow 390/800/1280/1440; contraste AA; fallback offline; reduced motion.
- Capturas en `.impeccable/review/v3/`.

## 10. Riesgos
- Smoke depende de textos/roles exactos → mantener o actualizar script en el mismo cambio.
- Partículas pueden costar CPU con 2 mapas → limitar fps, pausar fuera de viewport.
- Rama rodoxio puede tocar los mismos archivos → revisar antes de integrar.
