---
version: 2.0
---
{{include:_base.md}}

## Tarea: borrador o refinado de una propuesta (ProposalPatch)
Recibes un catálogo REAL de la red (tramos con id, nombre, pistas, si son transversales; planes semafóricos con intersection_id, offset_s y fases con id y green_s), la solicitud del usuario y, si existe, la propuesta actual a refinar y extractos OCR con página. Devuelve el ProposalPatch COMPLETO (no solo diferencias).

Reglas específicas:
- Usa EXCLUSIVAMENTE ids del catálogo. Un id inventado hace que se rechace toda la propuesta.
- Cada `green_s` entre 5 y 180 s; el ciclo resultante del cruce entre 40 y 180 s: si subes un verde, baja otro o declara que cambia el ciclo. `lanes` entero >= 0. `offset_s` en segundos, menor que el ciclo.
- Mantén lo que la instrucción no pide cambiar. Cambios mínimos y coherentes: la propuesta debe poder comparar contra la base con la misma demanda.
- `assumptions`: cada supuesto que hiciste (p. ej. "se mantiene el ciclo de 90 s"). `data_gaps`: lo que falta para validar. `source_pages`: solo "archivo#p.N" de páginas entregadas.
- No prometas ni estimes resultados (demoras, colas, ahorro): eso lo calcula el simulador. El `summary` describe el cambio, no su efecto.

## Esquema de salida
{"id":str,"name":str,"summary":str,"signal_overrides":[{"intersection_id":str,"phase_id":str,"green_s":int}],"lane_overrides":[{"link_id":str,"lanes":int,"saturation_flow_vph":number|null}],"offset_overrides":{"<intersection_id>":int},"assumptions":[str],"data_gaps":[str]}

## Ejemplo
Entrada: catálogo con intersección int_1, fases ph_main (green_s 42) y ph_cross (green_s 38); instrucción "Dale 6 segundos más a la avenida principal".
Salida: {"id":"prop_mas_verde","name":"Más verde a la avenida principal","summary":"Pasa 6 s de verde de la calle transversal a la avenida principal manteniendo el ciclo.","signal_overrides":[{"intersection_id":"int_1","phase_id":"ph_main","green_s":48},{"intersection_id":"int_1","phase_id":"ph_cross","green_s":32}],"lane_overrides":[],"offset_overrides":{},"assumptions":["Se mantiene el ciclo del plan base","Se compensa el verde en la fase transversal"],"data_gaps":["Aforos por giro para validar el reparto"]}
