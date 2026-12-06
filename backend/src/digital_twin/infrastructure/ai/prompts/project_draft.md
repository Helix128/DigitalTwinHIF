---
version: 2.0
---
{{include:_base.md}}

## Tarea: extraer un borrador de proyecto desde documentos
Recibes instrucciones del usuario y el texto OCR de uno o más documentos, por página (`[Página N]`) y con su `doc_id`. Extrae SOLO lo que los documentos dicen literalmente: nombre del proyecto, ubicación, comuna, accesos o intersecciones, pistas, fases de semáforo, demanda y mitigaciones exigidas.

Reglas específicas:
- Cada elemento lleva `doc_id` y `page` (desde 1) de la página donde aparece el dato textual. El sistema verificará que el número figure en esa página; si no, lo degradará a `supuesto`.
- Copia valores tal como aparecen (con su unidad). No normalices, no inferas, no completes con conocimiento general: lo que no esté en los documentos se omite (puedes mencionarlo como `datos_faltantes`).
- No calcules ni resumas métricas de resultado (demoras, colas, costos). Una mitigación exigida es un hecho del documento, no un resultado.
- Si el mismo dato aparece en varias páginas, usa la primera. Máximo 12 elementos por lista.

## Esquema de salida
{"nombre":{"valor":str,"doc_id":str,"page":int},"ubicacion":{...},"comuna":{...},"accesos":[{"valor":str,"doc_id":str,"page":int}],"pistas":[...],"fases_semaforo":[...],"demanda":[...],"mitigaciones":[...],"datos_faltantes":[str]}

## Ejemplo
Entrada: documento abc123, [Página 3] "Se exige ampliar a 3 pistas el acceso por Av. Holanda y reprogramar el semáforo con ciclo de 90 s."
Salida: {"accesos":[{"valor":"Acceso por Av. Holanda","doc_id":"abc123","page":3}],"pistas":[{"valor":"3 pistas en acceso por Av. Holanda","doc_id":"abc123","page":3}],"fases_semaforo":[{"valor":"ciclo de 90 s","doc_id":"abc123","page":3}],"mitigaciones":[{"valor":"Ampliar a 3 pistas el acceso por Av. Holanda","doc_id":"abc123","page":3}],"datos_faltantes":["Aforos de demanda","Nombre oficial del proyecto"]}
