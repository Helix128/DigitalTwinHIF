# Supuestos de programación semafórica

**Estatus: `supuesto`.** Ningún tiempo de semáforo del gemelo digital es observado ni publicado. No existe fuente oficial en el repo para ellos.

## Qué se usó

Cada plan base trae `"data_status": "supuesto"` en su archivo de caso. Ciclo de referencia de 90 s (verde + amarillo + todo rojo de las dos fases).

| Caso | Plan | Cruce | Desfase | Fase | Verde (s) | Amarillo (s) | Todo rojo (s) |
|---|---|---|---|---|---|---|---|
| `cases/costanera_nueva_tajamar.json` | `plan_base_tajamar` | Andrés Bello con Nueva Tajamar | 0 | `ph_ab_main` | 42 | 3 | 2 |
| | | | | `ph_tajamar_cross` | 38 | 3 | 2 |
| | `plan_base_tobalaba` | Andrés Bello con Nueva Tobalaba | 40 | `ph_ab_rec` | 45 | 3 | 2 |
| | | | | `ph_tobalaba_cross` | 35 | 3 | 2 |
| `cases/costanera_holanda_hospital.json` | `plan_base_holanda_ab` | Holanda con Andrés Bello | 0 | `ph_ab_holanda` | 50 | 3 | 2 |
| | | | | `ph_holanda_out` | 30 | 3 | 2 |

## Por qué son supuestos

- No tenemos la programación vigente (fases, ciclos, desfases) ni los aforos por giro. Se piden a UOCT/Subtrans mediante la [ficha ChileAtiende 23628](https://www.chileatiende.gob.cl/fichas/23628-solicitar-informacion-de-transito). Solicitud pendiente.
- Croma no cubre aforos ni semáforos de UOCT. No se le atribuyen.
- Firecrawl tampoco los entrega: ninguna fuente de su catálogo publica programación semafórica.
- **Origen de los valores concretos (42, 45, 50 s, etc.): no registrado.** Son valores de referencia fijados al armar los casos, sin nota de procedencia. El desfase de 40 s en Nueva Tobalaba se dejó adverso a propósito, para que el caso base muestre el traslado de fila.

## Cómo se usan

- Escenario base e intervención comparten la misma demanda y el mismo plan de partida. La intervención solo cambia lo que declara su propuesta.
- Las conclusiones se informan por rangos de sensibilidad (carga baja, media y alta) y se indica dónde cambia el resultado.
- Ante el jurado se presentan como «plan base de referencia, supuesto», nunca como medición. Una mejora del optimizador es una proyección sobre este plan supuesto, no un ahorro observado.

## Cómo se cierra la brecha

1. Recibir de UOCT/Subtrans la programación vigente de los tres cruces y los aforos por giro en hora punta.
2. Reemplazar los valores de la tabla, cambiar `data_status` a `publicado` u `observado` según corresponda, y anotar fecha, unidad, alcance y URL oficial.
3. Volver a correr `cd backend && uv run pytest` y revisar `backend/tests/fixtures/golden_cases.json`, porque los resultados cambian.

Véase también [fuentes y límites](fuentes.md), [alcance](../decisiones/alcance.md) y [simulador](../diseno/simulador.md).
