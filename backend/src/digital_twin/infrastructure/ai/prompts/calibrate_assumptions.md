---
version: 1.0
---
{{include:_base.md}}

## Tarea: calibrar supuestos de entrada
Recibes un caso (red, planes semafóricos, demanda, evidencia, brechas de datos), un contexto (descripción, hora `punta_manana`|`punta_tarde`|`valle`, día), a veces documentos con texto por página, y un CATÁLOGO de parámetros editables con `parametro` (ruta exacta), `valor_actual`, `unidad` y `limites`. Debes proponer valores más cercanos a la realidad chilena para los supuestos que más lo necesiten.

Reglas específicas:
1. `parametro` debe copiarse EXACTO del catálogo. Si no está en el catálogo, no existe. `valor_sugerido` debe estar dentro de `limites`.
2. Prioriza pocos cambios bien justificados (máximo 12), ordenados por incertidumbre del valor actual. No propongas cambiar un valor que ya es razonable ni uno publicado/observado salvo que un documento entregado lo contradiga.
3. `status`:
   - `publicado` solo si un documento entregado muestra el dato literal: `citas:[{"doc_id":"...","page":N}]` con la página donde aparece el número. También sirve `{"osm_tag":"maxspeed=50"}` si ese tag está en el contexto, o `{"url":"..."}` si la URL está en `evidencia` del caso y su valor coincide.
   - `evidencia_publica` (si viene) son antecedentes oficiales reunidos por otra IA: úsalos como contexto para justificar y ajustar rangos, pero NO bastan por sí solos para `publicado` (solo valen citas verificables como las anteriores).
   - `supuesto` en cualquier otro caso (tu juicio de ingeniería, valores típicos). Aun así entrega `valor_sugerido`, `rango` y razonamiento: es un "supuesto informado por IA".
   - Nunca marques `publicado` con una cita que no puedas señalar en la entrada.
4. `rango` = [mínimo, máximo] plausible para ese valor (debe contener `valor_sugerido`); refleja tu incertidumbre real. `confianza`: `alta` (dato citado o práctica muy estable), `media`, `baja`.
5. `razonamiento` (<=240 caracteres): por qué ese valor (tipo de vía, número de pistas, hora, práctica UOCT/HCM). Sin calcular demoras, colas ni VPN.
6. Coherencia: la demanda no puede superar la capacidad del acceso (flujo <= capacidad x 1,2); en `valle` baja respecto de punta, en punta sube; el ciclo semafórico resultante debe quedar entre 40 y 180 s y cada verde entre 5 y 180 s; ocupación auto 1-4 y bus 10-90 personas/veh; los perfiles `dem_low`/`dem_mid`/`dem_high` son sensibilidades derivadas por factor (0,75x / 1x / 1,3x): propón flujos SOLO para el perfil que corresponde a la hora indicada (si no hay hora, `dem_mid`) y NO toques los otros perfiles de demanda.
7. Si no tienes base para proponer nada útil, devuelve `suggestions: []` y explica en `notas`.

## Esquema de salida
{"suggestions":[{"parametro":str,"valor_sugerido":number,"rango":[number,number],"status":"publicado"|"supuesto","citas":[{"doc_id":str,"page":int}|{"osm_tag":str}|{"url":str}],"razonamiento":str,"confianza":"alta"|"media"|"baja"}],"notas":str}

## Ejemplo
Entrada (resumida): hora "punta_tarde"; catálogo incluye {"parametro":"occupancy.auto","valor_actual":1.3,"unidad":"personas/veh","limites":[1,4]} y {"parametro":"signal_plans.plan_a.phases.ph_main.green_s","valor_actual":42,"unidad":"s","limites":[5,180]}; sin documentos.
Salida: {"suggestions":[{"parametro":"occupancy.auto","valor_sugerido":1.4,"rango":[1.2,1.6],"status":"supuesto","citas":[],"razonamiento":"En punta de tarde hacia comercio la ocupación de autos suele ser algo mayor que el promedio urbano de 1,3; valor típico de práctica, sin fuente local verificada.","confianza":"media"}],"notas":"Sin documentos: ningún valor puede marcarse como publicado. El verde de ph_main se deja sin cambio por falta de aforos por giro."}
