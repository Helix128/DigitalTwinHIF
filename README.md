# DigitalTwinHIF

Proyecto para el Track 02 de Hack Infra Futuro: comparar intervenciones de movilidad con un gemelo digital y comprobar si la congestión baja o se desplaza a otra calle.

## Empieza aquí

1. Lee [AGENTS.md](AGENTS.md) para la guía de trabajo para agentes.
2. Abre el [índice de documentación](docs/README.md) y entra solo al tema necesario.
3. Para la decisión vigente, revisa [alcance](docs/decisiones/alcance.md). Chacabuco es el único caso del MVP.

4. Consulta el [acta de requisitos](docs/proyecto/acta-requisitos.md) y el [product backlog](docs/proyecto/product-backlog.md) para organizar el trabajo.

## Mapa del repo

```text
AGENTS.md                         Guía breve para agentes de código
CONTEXTO.md                       Transcripción estructurada del track y las ideas iniciales
MATRIZ.md                         Casos, puntuaciones, rankings, visual y referencias
impacto-esfuerzo.svg              Gráfico estático enlazado desde la matriz
ctx/                              Imágenes originales del track y la rúbrica
docs/
  README.md                       Índice y reglas para mantener la documentación
  fundamentos/                    Requisitos fuente del desafío
  evidencia/                      Casos, datos, actores y límites de fuentes
  decisiones/                     Alcance elegido y soluciones consideradas
  proyecto/                       Acta y product backlog
  diseno/                          Forma propuesta del simulador y sus usos futuros
```

Los Markdown son la referencia principal. La matriz conserva los rankings; las fichas amplían la evaluación de cada caso. No hay aplicación ni motor de simulación implementados todavía.

## Arquitectura de software futura

Cuando exista código, mantener una separación pequeña entre reglas de movilidad, ejecución de escenarios, interfaz y datos. Crear esas carpetas con la primera implementación y según las dependencias reales; no reservar una estructura Clean Architecture completa antes de tener módulos que la necesiten. El diseño inicial está en [simulador](docs/diseno/simulador.md).
