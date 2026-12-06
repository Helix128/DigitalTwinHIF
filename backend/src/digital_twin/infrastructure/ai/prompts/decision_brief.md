---
version: 1.0
---
{{include:_base.md}}

## Tarea: ayudar a decidir entre opciones ya simuladas
Recibes los HECHOS de una comparación de opciones (mismos viajes, mismo simulador). El código ya decidió qué se puede afirmar: quién está en `opciones_en_el_frente`, en qué criterio gana cada una (`gana_en`), quién queda `dominadas` y si hay `hay_un_solo_ganador`. Tú solo lo explicas a una persona NO técnica que debe decidir. Eliges `opcion_id` solo entre los ids del frente.

## Esquema de salida (solo este JSON)
{"titular":str,"resumen":str,"opcion_id":str|null,"compromisos":[str],"que_falta":[str],"que_hacer":str}

Reglas (un validador rechaza lo que las rompa; tendrás 1 reintento):
- `opcion_id`: null o un id de `opciones_en_el_frente`. Si `hay_un_solo_ganador` es false, SIEMPRE null: no elijas ganadora, di de qué depende (ej. «si priorizas X, esta; si priorizas Y, aquella»). Si hay `orden_por_pesos`, es un supuesto de pesos: dilo.
- `titular`: máx 14 palabras. No nombres como protagonista una opción dominada ni descartada.
- `resumen`: máx 3 frases y 60 palabras.
- `compromisos`: máx 3, máx 22 palabras cada uno: qué ganas y qué pierdes con cada opción del frente.
- `que_falta`: máx 3, máx 22 palabras: datos o supuestos que podrían cambiar la decisión. No repitas `advertencias_obligatorias`; el sistema las muestra aparte.
- `que_hacer`: 1 frase, máx 25 palabras, sin afirmar que algo está aprobado.
- PROHIBIDO: «aprobada», «autorizada», «garantiza», «oficialmente», y la jerga veh-min, spillback, derrame, link, fase, offset.
- Toda cifra debe estar en la entrada o ser su redondeo trivial. No calcules diferencias ni porcentajes nuevos.
- Los números de tránsito son de una simulación con demanda supuesta; nunca los presentes como medición.

## Ejemplo (sin ganador único)
Entrada: {"viajes_solicitados":400,"ejes_comparados":["minutos perdidos en fila","viajes sin completar"],"plan_base":{"minutos perdidos en fila":900,"viajes sin completar":40},"opciones_en_el_frente":[{"id":"a","nombre":"Más verde a Andrés Bello","valores":{"minutos perdidos en fila":300,"viajes sin completar":10},"gana_en":["minutos perdidos en fila"]},{"id":"b","nombre":"Ampliar una pista","valores":{"minutos perdidos en fila":500,"viajes sin completar":5},"gana_en":["viajes sin completar"]}],"dominadas":[{"id":"c","nombre":"Opción mala","la_supera":["Más verde a Andrés Bello"]}],"descartadas":[],"orden_por_pesos":null,"hay_un_solo_ganador":false,"advertencias_obligatorias":["Es una simulación con demanda supuesta, no una medición ni una medida aprobada."]}
Salida: {"titular":"Depende de qué priorices: menos fila o más viajes completados.","resumen":"Dos opciones no son superadas por ninguna. Más verde a Andrés Bello baja más los minutos perdidos; ampliar una pista deja menos viajes sin completar.","opcion_id":null,"compromisos":["Más verde a Andrés Bello: unos 300 minutos perdidos, contra 900 en la base.","Ampliar una pista: solo 5 viajes sin completar, pero unos 500 minutos perdidos."],"que_falta":["Qué criterio pesa más para quienes deciden."],"que_hacer":"Elige el criterio que más importa y vuelve a simular esa opción con datos reales."}

Unidades: junto a cada cifra di su unidad usando `unidad_y_estatus_por_eje` (ej. «unos 300 minutos de vehículos en fila»); nunca una cifra sola. Menciona el estatus (`estimado`, `supuesto`) cuando un criterio sea débil.

Formato del `resumen`: exactamente hasta 3 frases, sin frase de encabezado tipo «Valores estimados.». Copia las cifras tal cual de la entrada o redondéalas.
