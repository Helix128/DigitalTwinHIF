# Remus

**Remus, powered by Karp** · Marca del producto y nombre del motor de simulación. [Decisión de nombre](docs/decisiones/nombre-marca.md).

Proyecto para el Track 02 de Hack Infra Futuro: gemelo digital reproducible para comparar intervenciones de movilidad con la misma demanda, comprobar si la congestión baja o se traslada a otra calle, y vincular el riesgo territorial con decisiones B2B/B2B2G de inversión y atraso regulatorio.

## Encuentra rápido

| Si buscas… | Abre… |
|---|---|
| **¿Qué mostramos al jurado (MVP vigente)?** | [Alcance y Roadmap F1–F5: Costanera Center](docs/decisiones/alcance.md) · [Rúbrica del track](docs/fundamentos/track.md) |
| **¿Qué se comprobó sobre el Costanera Center?** | [Cronología y fuentes](docs/evidencia/costanera-center.md#cronología-documentada) · [Hospital Metropolitano, polución y camas](docs/evidencia/costanera-center.md#hospital-metropolitano--motivo-sanitario-y-capacidad-observada) |
| **¿Qué dijo el mentor 1?** | [Relato del equipo sobre la conversación](docs/evidencia/conversacion-mentor.md#relato-del-equipo) |
| **¿Qué planteó el mentor 2 sobre el costo de los atrasos?** | [Riesgo regulatorio y costo del atraso](docs/evidencia/mentor-2-riesgo-regulatorio.md) · Vivo Santiago, Alto Las Condes 2 y data center de Cerrillos |
| **¿Qué datos podemos usar y cómo se conectan Croma y Mistral?** | [Fuentes y brechas](docs/evidencia/fuentes.md) · [Propuesta de integración](docs/diseno/consulta-y-simulacion.md) |
| **¿Qué modelo comercial acordamos?** | [B2B2G + B2B](docs/proyecto/acta-requisitos.md#modelo-comercial-acordado) |
| **¿Qué toca hacer ahora (paralelo F1–F5)?** | [Product backlog](docs/proyecto/product-backlog.md) · [Repartición de trabajo](docs/proyecto/reparticion-trabajo.md) |
| **¿Cómo implementar el optimizador semafórico (Rodolfo)?** | [Guía técnica del optimizador sin traslado de colas](docs/diseno/optimizador-semaforico.md) |
| **¿Cómo se evaluaron los 20 casos previos?** | [Matriz de casos y puntajes](MATRIZ.md) · [Evidencia de actores](docs/evidencia/actores.md) |

[Índice completo de documentación](docs/README.md) · [Guía para agentes](AGENTS.md)

## Configuración rápida (Fase 1 · Clean Architecture)

**Arranque rápido (un comando):**

- Linux / macOS: `./remus.sh`
- Windows: doble clic en `remus.cmd` (o `.\remus.ps1` en PowerShell)

Requiere [uv](https://docs.astral.sh/uv/), Node.js 20+, pnpm y curl. El script crea `.env` si falta, genera `ADMIN_TOKEN`, instala dependencias, libera los puertos 8000/5173 si los ocupa un Remus anterior, levanta API y web y abre `http://localhost:5173`. Ctrl+C detiene todo.

Croma: con plan pagado (`CROMA_PLAN=paid`, defecto) el único límite son los créditos; Remus aplica solo un freno diario por servicio (`CROMA_DAILY_BUDGET_PER_ENDPOINT`, 0 = sin tope). El saldo se ve en `/admin/cuotas`. Estado completo y pendientes: [docs/proyecto/traspaso-agy.md](docs/proyecto/traspaso-agy.md).

**Manual:**

1. Copia `.env.example` a `.env` y agrega tus claves (`MISTRAL_API_KEY`, `CROMA_API_KEY`, `FIRECRAWL_API_KEY`); todas son opcionales.
2. Ejecuta los tests del backend con `uv`:
   ```bash
   cd backend
   uv sync --extra dev
   uv run pytest
   ```
3. Levanta la API de desarrollo:
   ```bash
   cd backend
   uv run uvicorn digital_twin.interfaces.http.app:create_app --factory --reload
   ```

Pasos completos desde un checkout limpio (tests, build, e2e, smoke y qué no está en git): [docs/proyecto/reproducir.md](docs/proyecto/reproducir.md).

## Mapa del repo

```text
AGENTS.md                         Guía para agentes (evidencia + Clean Architecture)
.env.example                      Plantilla de credenciales (Croma, Mistral)
cases/                            Casos versionados en JSON y schema oficial
backend/                          Python 3.14 (uv) + FastAPI con Clean Architecture
  src/digital_twin/
    domain/                       Entidades puras e invariantes (cero frameworks)
    application/                  Casos de uso y puertos (Protocols)
    infrastructure/               Motor vial, VPN, repos JSON, Croma y Mistral
    interfaces/                   API HTTP (FastAPI) y DTOs Pydantic
  tests/                          Tests de fronteras arquitectónicas e invariantes
frontend/                         React + Vite + TypeScript + MapLibre GL (F3–F4)
docs/                             Documentación, evidencia, decisiones y backlog
MATRIZ.md                         Casos, puntuaciones, rankings y referencias
```
