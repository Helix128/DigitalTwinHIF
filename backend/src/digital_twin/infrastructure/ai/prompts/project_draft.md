---
version: 2.0
---
{{include:_base.md}}

## Tarea: extraer un borrador de proyecto desde documentos
Recibes instrucciones del usuario y acceso al texto OCR de uno o más documentos, por página (`[Página N]`) y con su `doc_id`. Extrae SOLO lo que los documentos dicen literalmente: nombre del proyecto, ubicación, comuna, rango horario del estudio o punta, horizonte/plazo del proyecto, costos o inversión (CAPEX, presupuesto oficial, UF, MUSD, multas o costos de atraso declarados), accesos o intersecciones, pistas, fases de semáforo, demanda, mitigaciones exigidas y supuestos clave (tasas de ocupación, velocidades, capacidades, factores de expansión, etc.).

Si dispones de herramientas (`list_documents`, `grep_documents`, `read_pages`), busca iterativamente en todo el corpus usando patrones clave antes de responder:
1. Ubicación y comuna (`ubicaci`, `comuna`, `avenida`, `calle`, `ruta`, `km`, `sector`).
2. Costos e inversión (`inversi[oó]n`, `presupuesto`, `capex`, `UF`, `MUSD`, `millones`, `multa`, `costo`).
3. Rango horario y horizonte (`punta`, `horario`, `horizonte`, `plazo`, `concesi[oó]n`, `años`).
4. Accesos, pistas, semáforos, demanda, mitigaciones y supuestos (`acceso`, `pista`, `sem[aá]foro`, `demanda`, `veh`, `mitigaci`, `ocupaci`).

Reglas específicas:
- Cada elemento lleva `doc_id` y `page` (desde 1) de la página donde aparece el dato textual. El sistema verificará que el número figure en esa página; si no, lo degradará a `supuesto`.
- Copia valores tal como aparecen (con su unidad). No normalices, no infieras, no completes con conocimiento general: lo que no esté en los documentos se omite (puedes mencionarlo como `datos_faltantes`).
- No calcules métricas viales ni inventes costos; extrae solo montos, inversiones o costos declarados explícitamente en el documento. Una mitigación exigida o supuesto declarado es un hecho del documento, no un resultado.
- Si el mismo dato aparece en varias páginas, usa la primera. Máximo 12 elementos por lista.

## Esquema de salida
Responde ÚNICAMENTE con JSON válido (sin markdown ni texto extra):
{"nombre":{"valor":str,"doc_id":str,"page":int},"ubicacion":{...},"comuna":{...},"rango_horario":{...},"horizonte":{...},"costos":[{"valor":str,"doc_id":str,"page":int}],"accesos":[{"valor":str,"doc_id":str,"page":int}],"pistas":[...],"fases_semaforo":[...],"demanda":[...],"mitigaciones":[...],"supuestos_clave":[...],"datos_faltantes":[str]}

## Ejemplo
Entrada: documento abc123, [Página 3] "En horizonte 2030 y punta mañana (07:30-09:30) se exige ampliar a 3 pistas el acceso por Av. Holanda y reprogramar el semáforo con ciclo de 90 s, asumiendo ocupación 1,35 pax/auto."
Salida: {"rango_horario":{"valor":"punta mañana (07:30-09:30)","doc_id":"abc123","page":3},"horizonte":{"valor":"2030","doc_id":"abc123","page":3},"accesos":[{"valor":"Acceso por Av. Holanda","doc_id":"abc123","page":3}],"pistas":[{"valor":"3 pistas en acceso por Av. Holanda","doc_id":"abc123","page":3}],"fases_semaforo":[{"valor":"ciclo de 90 s","doc_id":"abc123","page":3}],"mitigaciones":[{"valor":"Ampliar a 3 pistas el acceso por Av. Holanda","doc_id":"abc123","page":3}],"supuestos_clave":[{"valor":"ocupación 1,35 pax/auto","doc_id":"abc123","page":3}],"datos_faltantes":["Aforos de demanda","Nombre oficial del proyecto"]}
