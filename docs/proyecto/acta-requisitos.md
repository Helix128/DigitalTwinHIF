# Acta de requisitos · Track 02

**Propósito.** Probar con un gemelo digital reproducible si una intervención vial o de obra en **Costanera Center** (Escenario 1: Andrés Bello–Nueva Tajamar; Escenario 2: Holanda–Hospital Metropolitano) reduce la congestión sin trasladar filas a calles vecinas, integrando evidencia pública trazable (Croma), aceleración estructurada de propuestas (Mistral) y evaluación B2B del riesgo regulatorio y costo del atraso (VPN en rangos).

**Principio.** Priorizar el problema. No enamorarse de la solución. Si los resultados favorecen el plan base o detectan traslado de cola, conservar esa conclusión en la demo. El LLM nunca calcula métricas viales ni financieras.

**Acuerdos de trabajo.** El [alcance](../decisiones/alcance.md) fija caso, escenarios, stack y roadmap F1–F5. Las [fuentes de datos](../evidencia/fuentes.md), [costanera-center.md](../evidencia/costanera-center.md) y [mentor-2-riesgo-regulatorio.md](../evidencia/mentor-2-riesgo-regulatorio.md) sustentan el diagnóstico documental y sus límites.

## Modelo comercial acordado

- **B2B2G (foco principal):** mandante privado, inmobiliaria, desarrollador de infraestructura o consultora que evalúa dónde, cuándo y bajo qué diseño invertir o mitigar antes de tramitar con la autoridad pública ([SEIM](https://www.chileatiende.gob.cl/fichas/100450/1/pdf#page=1), SEIA, DOM). La autoridad conserva la revisión y aprobaciones formales.
- **B2B interno:** comparación temprana de accesos, etapas de obra, brechas de datos y sensibilidad financiera del atraso/rediseño antes de comprometer CAPEX.
- **B2G selectivo:** solo caso a caso con necesidad y presupuesto confirmados. **B2CC descartado** tras revisión con Mentor 2.

**Primera oferta a validar.** Piloto pagado para un proyecto y una decisión concreta (ej. acceso o etapa inmobiliaria/industrial). Entrega alternativas comparadas con misma demanda, brechas a levantar y rango de impacto financiero por atraso. La disposición a pagar queda por validar con un caso real.

## Requisitos y aceptación

| ID | Requisito | Criterio de aceptación |
|---|---|---|
| R1 | Configurar red y expediente con procedencia | Cada escenario JSON incluye cruces, accesos, giros, capacidad y almacenamiento finitos, e historial regulatorio. Cada dato declara unidad, fecha/vigencia, alcance y tipo (`observado / publicado / estimado / supuesto`). |
| R2 | Comparar planes en igualdad de condiciones | Base y Propuesta consumen exactamente la misma lista de viajes, horas solicitadas, destinos, red y horizonte. La semilla y parámetros quedan versionados y verificados por test. |
| R3 | Representar propagación de colas (spillback) | Un tramo lleno bloquea la descarga desde aguas arriba. Las solicitudes que no logran ingresar permanecen en espera exterior contabilizada. |
| R4 | Medir efectos totales, locales y traslado | Ambos planes reportan demora total (`veh·min`, incluida espera exterior hasta el corte), cola máxima por acceso (vehículos), completados y pendientes (`completados + pendientes == solicitados`), y alerta explícita si una cola empeora en otra calle o alcanza el tramo anterior. |
| R5 | Evaluar sensibilidad bajo demanda supuesta | Ejecutar ambos planes en cargas baja, media y alta rotuladas como supuestos. Reportar dónde la propuesta mejora, empeora o invierte el resultado. |
| R6 | Integrar evidencia Croma con fallback seguro | Consultar endpoints chilenos reales de Croma (Red Movilidad, LeyChile, CMF/web) devolviendo valor, unidad, fecha y fuente oficial. Si falla la red, usar caché oficial versionado marcándolo visiblemente. |
| R7 | Acelerar propuestas nuevas con Mistral validado | Permitir ingresar texto o PDF (OCR con página de origen) para generar un borrador JSON de propuesta (`ProposalPatch`) con supuestos y brechas. Un validador determinista rechaza calles/fases inexistentes; el usuario confirma antes de simular. |
| R8 | Evaluar costo B2B del atraso en rangos | Calcular delta VPN determinista entre calendario base y escenario con atraso/rediseño/cancelación usando rangos y supuestos editables, vinculado a hitos regulatorios reales sin inventar pérdidas contables no documentadas. |
| R9 | Clean Architecture y demo reproducible | `domain` sin dependencias de frameworks, verificado por test automático de fronteras. Otra persona reproduce backend + frontend + tests desde checkout limpio usando `.env.example` y la ficha de terreno. |

**Cierre de entrega.** Flujo técnico E2E cerrado primero (F1–F3), pulido visual en MapLibre GL después (F4), verificación limpia y ensayo al cierre (F5). [Product backlog](product-backlog.md) · [Track y rúbrica](../fundamentos/track.md)
