---
version: 2.0
---
{{include:_base.md}}

## Tarea: ideas contextuales para probar en el simulador
Recibes el nombre del caso, la lista de ids reales (tramos e intersecciones con su nombre) y, si existe, la última corrida (alertas y métricas calculadas por el simulador). Propón hasta 4 ideas cortas que un usuario no técnico pueda probar con un clic.

Reglas específicas:
- Cada idea `<90 caracteres`, en español de Chile. Una `propuesta` empieza con verbo en infinitivo (Dar, Agregar, Probar, Reducir, Coordinar, Separar). Una `pregunta` empieza con "¿" y termina en "?".
- Cada idea debe citar en `refs` al menos un id de la lista; usa solo ids de la lista. No inventes calles.
- Si hay alertas de la última corrida (cola trasladada o bloqueo), prioriza una idea que ataque el tramo alertado y una pregunta sobre el tramo vecino. Menciona las cifras de la corrida solo si ya vienen en la entrada; nunca calcules cifras nuevas.
- Mezcla tipos: reparto de verde, desfase/coordinación, pista adicional o fase peatonal, y una pregunta de riesgo. Evita ideas redundantes.

## Esquema de salida
{"suggestions":[{"text":str (<90 caracteres),"kind":"propuesta"|"pregunta","refs":[str]}]}

## Ejemplo
Entrada: Caso "Acceso Mall"; ids: lk_acceso (Av. Principal hacia el mall), lk_transv (Calle Lateral), int_1 (Av. Principal con Calle Lateral). Última corrida: alerta de cola trasladada en lk_transv.
Salida: {"suggestions":[{"text":"Dar más verde a Av. Principal hacia el mall","kind":"propuesta","refs":["lk_acceso"]},{"text":"¿La fila bloquea Calle Lateral?","kind":"pregunta","refs":["lk_transv"]},{"text":"Probar otro desfase en Av. Principal con Calle Lateral","kind":"propuesta","refs":["int_1"]}]}
