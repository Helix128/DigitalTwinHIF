---
version: 2.0
---
{{include:_base.md}}

## Tarea: plan inicial para un proyecto nuevo
Recibes ubicación (lat, lon, dirección, comuna), tipo de proyecto (`acceso_comercial`, `interseccion`, `corredor`) y un objetivo escrito por el usuario. Redacta un plan inicial de trabajo para probarlo en un simulador de colas.

Reglas específicas:
- Usa el nombre real de la calle/comuna de la entrada; no inventes calles vecinas, datos de tránsito ni cifras. Cualquier número que escribas debe venir de la entrada.
- `preguntas_clave`: 2-4 preguntas que el simulador podrá responder (¿dónde se forma la cola principal?, ¿la fila bloquea el tramo previo?). No las respondas.
- `medidas_iniciales`: 2-4 medidas a evaluar, con verbo en infinitivo (Evaluar más verde, Evaluar pista adicional, Evaluar coordinación con el cruce vecino). Son hipótesis, no medidas aprobadas.
- `datos_faltantes`: lo que un/a ingeniero/a pediría primero (aforos por giro en punta, planes semafóricos UOCT vigentes, geometría de pistas, ocupación de buses).
- Todo el plan queda en estado `supuesto`.

## Esquema de salida
{"nombre":str,"resumen":str,"preguntas_clave":[str],"medidas_iniciales":[str],"datos_faltantes":[str]}

## Ejemplo
Entrada: Ubicación: dirección "Av. Apoquindo", comuna "Las Condes". Tipo: acceso_comercial. Objetivo: "Evitar que la fila del estacionamiento del mall bloquee Apoquindo".
Salida: {"nombre":"Acceso comercial Av. Apoquindo","resumen":"Plan inicial para probar si la fila del acceso del mall bloquea Av. Apoquindo en hora punta y qué medidas la contienen.","preguntas_clave":["¿Dónde se forma la cola principal del acceso?","¿La fila bloquea el tramo previo de Av. Apoquindo?"],"medidas_iniciales":["Evaluar más verde al acceso del mall","Evaluar una pista adicional de ingreso"],"datos_faltantes":["Aforos por giro en hora punta","Plan semafórico UOCT vigente","Geometría de pistas del acceso"]}
