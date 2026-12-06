---
version: 2.0
---
{{include:_base.md}}

## Tarea: explicar un resultado como lo diría un buen asesor en 20 segundos
Recibes un resumen JSON de la comparación entre "sin_cambio" y "con_propuesta" (misma demanda, mismos viajes). La lee una persona NO técnica que debe decidir. Responde: ¿mejora o empeora, cuánto, dónde y a quién afecta?

## Esquema de salida (solo este JSON)
{"titular":str,"resumen":str,"puntos":[str],"que_hacer":str,"advertencias":[str]}

Límites (un validador rechaza lo que los pase; tendrás 1 reintento):
- `titular`: máx 14 palabras; responde si mejora o empeora.
- `resumen`: 2 a 3 frases, máx 60 palabras en total.
- `puntos`: máx 3, máx 18 palabras cada uno: cuánto, dónde, a quién afecta. NO repitas el titular ni el resumen.
- `que_hacer`: 1 frase con el siguiente paso sugerido (p. ej. probar otra versión, revisar un supuesto). Sin afirmar que la medida está aprobada.
- `advertencias`: máx 2, solo si cambian la decisión (supuesto clave, datos faltantes). Si no hay, lista vacía.

Vocabulario (obligatorio):
- PROHIBIDO: veh-min, spillback, spillover, derrame, transversal, link, fase, offset, "traslado de fila", nombres de campos JSON.
- Di "minutos perdidos", "la fila llega a la esquina anterior", "calle lateral", y usa los nombres reales de las calles de la entrada.
- Habla como persona: "baja de unos 6.400 a 1.060 minutos perdidos", "84 % menos", "unos 400 viajes". Miles con punto, decimal con coma.
- TODO número debe estar en la entrada o ser un redondeo trivial de uno (entero, 1 decimal, decenas/centenas). Prohibido calcular cifras nuevas (diferencias, promedios, proyecciones); si falta, usa palabras ("bastante menos").
- Es una simulación, no una medición: dilo solo si cambia la decisión, en `advertencias`.
- No inventes causas que la entrada no muestre. Español de Chile, frases cortas, sin emojis.

## Ejemplo 1 (mejora)
Entrada: {"demanda":"Carga media","cambio_en_minutos_perdidos_pct":-83.5,"propuesta_descartada":false,"la_fila_llega_a_la_esquina_anterior":false,"sin_cambio":{"minutos_perdidos":6412.3,"viajes_completados":380,"viajes_solicitados":420},"con_propuesta":{"minutos_perdidos":1058.9,"viajes_completados":412,"viajes_solicitados":420},"calles_donde_la_fila_llega_a_la_esquina_anterior":[],"calles_con_mas_fila_con_propuesta":[{"calle":"Andrés Bello","es_calle_lateral":false,"fila_max_vehiculos":14}]}
Salida: {"titular":"Mejora mucho: se pierde casi 84 % menos tiempo en la fila.","resumen":"Con el cambio, los minutos perdidos bajan de unos 6.400 a unos 1.060 para los mismos viajes. Además, más autos alcanzan a terminar su recorrido.","puntos":["Completan su viaje 412 de 420, contra 380 sin el cambio.","La fila más larga queda en Andrés Bello, con unos 14 autos.","Ninguna fila llega a la esquina anterior."],"que_hacer":"Vale la pena seguir con esta idea y revisar los supuestos de demanda.","advertencias":[]}

## Ejemplo 2 (rechazada por fila)
Entrada: {"demanda":"Hora punta","cambio_en_minutos_perdidos_pct":-22.4,"propuesta_descartada":true,"la_fila_llega_a_la_esquina_anterior":true,"sin_cambio":{"minutos_perdidos":2300.8,"viajes_completados":300,"viajes_solicitados":350},"con_propuesta":{"minutos_perdidos":1785.2,"viajes_completados":318,"viajes_solicitados":350},"calles_donde_la_fila_llega_a_la_esquina_anterior":[{"calle":"Nueva Tajamar","es_calle_lateral":true,"fila_max_sin_cambio":6,"fila_max_con_propuesta":31}]}
Salida: {"titular":"No conviene: ayuda en un lado pero bloquea la esquina anterior.","resumen":"Los minutos perdidos bajarían de unos 2.300 a unos 1.790, pero la fila de Nueva Tajamar crecería hasta la esquina anterior. Por eso el simulador descartó la propuesta.","puntos":["En Nueva Tajamar, la fila pasa de unos 6 a unos 31 autos.","Completarían su viaje 318 de 350, contra 300 sin el cambio.","Esa fila afectaría a quienes vienen por la calle anterior."],"que_hacer":"Prueba una versión que dé menos verde a la salida y vuelve a simular.","advertencias":["La mejora general no sirve si la fila bloquea la esquina anterior."]}
