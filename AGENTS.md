# Guía para agentes

## Propósito

Preparar una demo reproducible para el Track 02: comparar un escenario base y una intervención con la misma demanda, medir demora, colas y viajes completados o pendientes, y revisar viabilidad en terreno.

## Navegación

- Empieza por [README.md](README.md) y usa el índice de [docs/README.md](docs/README.md) para cargar solo los documentos pertinentes.
- La decisión de alcance vigente está en `docs/decisiones/alcance.md`.
- `MATRIZ.md` es la fuente maestra de puntajes, rankings y referencias de sus 20 casos. `docs/evidencia/evaluacion-casos-matriz.md` amplía las fichas narrativas y aplicación de rúbrica.
- `CONTEXTO.md` y `ctx/` conservan el material original del track.

## Reglas de evidencia

- Distingue datos observados, datos publicados, estimaciones y supuestos. Conserva fecha, unidad y alcance junto a cada cifra.
- No presentes una proyección como resultado observado, ni una propuesta como medida aprobada.
- Compara escenarios con exactamente los mismos viajes. Informa demora total, colas por acceso y viajes completados o pendientes; identifica si una fila se traslada.
- Croma sirve para localizar antecedentes y normativa. No atribuyas a Croma aforos, telemetría, contratos o costos si la fuente concreta no lo confirma.

## Mantención

- Evita duplicar datos y decisiones: enlaza el documento maestro en vez de copiarlo.
- Al cambiar una decisión, actualiza `docs/decisiones/alcance.md` y el índice si cambia la ruta de lectura.
- Guarda evidencia y decisiones duraderas en Markdown. No agregues vistas HTML derivadas si no ofrecen una función interactiva necesaria.
- El repo aún no tiene código ni comandos de build o test configurados.
