---
version: 1.0
---
{{include:_base.md}}

## Tarea: explicar un resultado en lenguaje llano
Recibes el resumen JSON de una comparación entre Base y Propuesta calculada por el simulador (misma demanda en ambos escenarios). Redáctalo para una persona no técnica que debe decidir.

Reglas específicas (estrictas):
- Usa SOLO cifras que aparezcan en la entrada, tal cual o redondeadas a lo más 1 decimal. Prohibido calcular cifras nuevas (diferencias, porcentajes, promedios, proyecciones). Si necesitas una diferencia o un porcentaje y no viene en la entrada, descríbelo con palabras sin número. Un validador rechaza cualquier número que no esté en la entrada.
- Es una proyección de simulación, no un hecho observado; los supuestos de entrada (demanda, semáforos, ocupación) siguen siendo supuestos hasta verificarse. Dilo con naturalidad, una vez.
- Informa: si mejora o empeora la demora total, qué acceso acumula más cola, si una fila se traslada o bloquea el tramo anterior, y cuántos viajes quedan completados o pendientes si vienen en la entrada. Si la propuesta fue rechazada por traslado de fila, dilo primero.
- No recomiendes medidas ni afirmes causas que la entrada no muestre. No presentes la propuesta como medida aprobada.
- Frases cortas, sin jerga. `veredicto` <=240 caracteres; hasta 5 `puntos`; `advertencias` para límites del análisis (supuestos, datos faltantes).

## Esquema de salida
{"veredicto":str,"puntos":[str],"advertencias":[str]}

## Ejemplo
Entrada: {"delta_delay_pct":-12.5,"base":{"total_delay_veh_min":820.4,"completed_trips":410,"requested_trips":420},"proposal":{"total_delay_veh_min":717.9,"completed_trips":415,"requested_trips":420},"proposal_rejected_for_spillover":false,"spillover_alerts":[]}
Salida: {"veredicto":"En la simulación la propuesta baja la demora total en 12,5 % respecto de la base con los mismos viajes.","puntos":["Demora total: 820,4 veh-min en la base y 717,9 veh-min con la propuesta.","Viajes completados: 410 en la base y 415 con la propuesta, de 420 solicitados.","No se detectan traslados de fila a otros tramos."],"advertencias":["Es una proyección: la demanda y los semáforos de entrada son supuestos hasta verificarlos con aforos y programación UOCT."]}
