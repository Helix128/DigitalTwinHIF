# Investigación overhaul v3 (síntesis de subagentes)

## R1 — Journey de persona no técnica (orden de preguntas)
1. ¿Mejora o empeora? → una frase arriba, Base vs Propuesta.
2. ¿Cuánto? → minutos por viaje y "minutos extra en total" (no "veh-min").
3. ¿Dónde? → acceso/calle (Andrés Bello, Holanda, Nueva Tajamar) y si la fila llega a la esquina anterior.
4. ¿A quién afecta? → viajes completados vs pendientes; mismos viajes en ambos.
5. ¿Cuánto cuesta? → "pérdida estimada hoy" en rango, supuestos visibles.
6. ¿Qué tan confiable? → observado/publicado/estimado/supuesto con fecha y fuente.

Glosario: tramo→"calle entre dos cruces"; spillback→"la fila se devuelve y bloquea el cruce anterior"; veh-min→"minutos extra en total"; VPN→"pérdida estimada hoy"; escenario→"Sin cambio (Base)" / "Con cambio (Propuesta)"; capa→"qué se dibuja en el mapa"; simulación→"prueba en modelo, no medición en calle"; observado→"medido"; publicado→"informe citado"; estimado→"calculado"; supuesto→"valor que puedes cambiar".

Reglas UX: respuesta primero; revelado progresivo (máx 2 niveles); lenguaje del usuario; explicar términos 1ª vez, frases <25 palabras; estado y fecha siempre; barras para comparar; color nunca solo; errores con qué hacer después. Fuentes: NN/g (dashboards-preattentive, progressive-disclosure, ten-usability-heuristics), GOV.UK clear language.

Contexto prensa (no usar como cifra del modelo): desde 31-jul-2026 Andrés Bello entre Antonio Bellet y Nueva Tajamar redujo pistas ~1 año (El Mostrador, 2026-08-02) — publicado.

## R3 — IA al frente
1. Caja de lenguaje natural como acción primaria. Placeholder: "Describe qué quieres probar, p. ej.: más verde para salir por Nueva Tajamar en hora punta. Las cifras las calcula el simulador."
2. Sugerencias (3–4 pills contextuales):
   - "Dar más verde a la salida por Nueva Tajamar en hora punta"
   - "Agregar una pista de viraje en Andrés Bello"
   - "Leer el PDF del estudio y proponer medidas"
   - "Explícame por qué se devuelve la fila"
3. Explicación inline ("Por qué: …") con datos del simulador, no de la IA.
4. Confirmación antes de aplicar: "¿Simular este borrador? La IA no calcula cifras: las calcula el simulador."
5. Citar página del PDF; sin fuente → "supuesto".
6. Carga por etapas: "Leyendo PDF con Mistral…" → "Redactando borrador con Inkling 2 Mini…". Error con siguiente paso.
7. Transparencia: "Qué hizo la IA: leyó N páginas, redactó 1 borrador, no calculó métricas."
8. Confianza: etiqueta "Borrador, no aprobado" en vez de puntaje.
Procedencia: "Leído por Mistral (OCR) → redactado por Inkling 2 Mini · Borrador, no aprobado."
Fuentes: Microsoft HAX G2/G7/G9/G10/G11/G15/G16/G18; Google PAIR explainability-trust; NN/g prompt-suggestions, explainable-ai; shapeof.ai.

## Backend (hecho)
- Inkling si `INKLING_API_KEY`, si no Mistral texto. OCR siempre Mistral → Inkling.
- `POST /api/ai/draft-proposal` (alias de `/api/mistral/draft-proposal`). Respuesta: `{"draft": {...}, "pipeline": {"text_model": "inkling-2-mini"|"mistral-small-latest", "ocr_model": "mistral-ocr-latest"|null}}`.
- pytest 62 passed.

## R2 — Layout map-first
1. Mapa = región principal (flex); paneles secundarios más angostos. (ArcGIS app layouts)
2. Desktop: barra 3rem; izq 22rem entrada; centro mapas; der 24rem resultado.
3. <600px: mapa full, paneles como bottom sheet no modal persistente (NN/g bottom-sheet; SAP Fiori map). Estados: peek ~5rem, medio ~45%, full. Controles/reproductor suben con el sheet.
4. Targets ≥24px (WCAG 2.5.8), ideal 44px en táctil.
5. Progressive disclosure 2 niveles; un solo primario por vista ("Simular").
6. Color no codifica magnitud solo; sin gauges ni pies.
7. Comparación: lado a lado en ancho; swipe/segmented Base|Propuesta en móvil.
8. Reproductor de tiempo flotante inferior (~3.5rem) sincronizado a ambos mapas.
9. Panel resultado en orden: veredicto → cifras (demora, colas, completados/pendientes) → costo (rango) → evidencia (plegada).
10. Antipatrones: cards dentro de cards, badges en todo, hero metric con gradiente, botones de igual peso.
