# Guía para agentes

## Propósito

Entregar un gemelo digital reproducible para el Track 02 centrado en **Costanera Center** (Escenario 1: Andrés Bello–Nueva Tajamar; Escenario 2: Holanda–Hospital Metropolitano): comparar un escenario base y una intervención con la misma demanda, medir demora, colas y viajes completados o pendientes, detectar traslados de fila, consultar evidencia pública en **Croma**, acelerar borradores de propuestas con **Mistral** y cuantificar riesgo regulatorio/costo del atraso en rangos (B2B/B2B2G).

## Navegación

- Empieza por [README.md](README.md) y usa el índice de [docs/README.md](docs/README.md) para cargar solo los documentos pertinentes.
- La decisión de alcance, stack y roadmap F1–F5 vigentes están en `docs/decisiones/alcance.md`.
- Los requisitos y criterios de aceptación están en `docs/proyecto/acta-requisitos.md` y el backlog paralelo en `docs/proyecto/product-backlog.md`.
- `MATRIZ.md` es la fuente maestra de puntajes y referencias de los 20 casos previos.
- Todo cambio de interfaz sigue `docs/decisiones/principios-ux.md` («No me hagas pensar») y `docs/decisiones/manual-marca.md`.

## Reglas de Clean Architecture (obligatorias)

El código de `backend/src/digital_twin/` sigue estrictamente la Regla de Dependencia (las dependencias solo apuntan hacia adentro):

1. **`domain/` (más interno):** dataclasses puros, tipos de valor y reglas de negocio. **PROHIBIDO** importar `fastapi`, `pydantic`, `httpx`, `mistralai`, `starlette` ni I/O de red/disco.
2. **`application/`:** casos de uso y puertos (`typing.Protocol`). Solo puede importar `domain/` y biblioteca estándar. **PROHIBIDO** importar `infrastructure/` o `interfaces/`.
3. **`infrastructure/`:** implementaciones concretas de los puertos (`simulation/`, `finance/`, `persistence/`, `integrations/croma_adapter.py`, `integrations/mistral_adapter.py`). Puede importar `domain/`, `application/` y librerías externas.
4. **`interfaces/` (más externo):** FastAPI, esquemas Pydantic HTTP y composición de dependencias. Convierte DTOs ↔ `domain` y delega toda lógica a `application/`.

Cualquier cambio debe mantener en verde `uv run pytest` en `backend/`, incluido `tests/test_architecture_boundaries.py`.

## Reglas de evidencia

- Distingue siempre `observado`, `publicado`, `estimado` y `supuesto`. Conserva fecha, unidad, alcance y URL oficial junto a cada cifra.
- No presentes una proyección como resultado observado, ni una propuesta como medida aprobada.
- Compara escenarios con exactamente los mismos viajes (`completados + pendientes == solicitados`). Informa demora total, colas por acceso y si una fila se traslada o bloquea el tramo anterior.
- **Mistral** solo genera borradores estructurados de propuestas validados contra el grafo real; jamás calcula métricas viales ni financieras.
- **Croma** sirve para consultar endpoints chilenos cubiertos (Red Movilidad, LeyChile, CMF, SII/web) y localizar antecedentes. No le atribuyas aforos UOCT ni pérdidas contables no confirmadas.

## Comandos de verificación

```bash
cd backend && uv sync --extra dev && uv run pytest
```
