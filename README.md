# DigitalTwinHIF

Proyecto para el Track 02 de Hack Infra Futuro: comparar intervenciones de movilidad con un gemelo digital y comprobar si la congestión baja o se desplaza a otra calle.

## Encuentra rápido

| Si buscas… | Abre… |
|---|---|
| **¿Qué dijo el mentor?** | [Relato del equipo sobre la conversación](docs/evidencia/conversacion-mentor.md#relato-del-equipo) |
| **¿Qué planteó el mentor 2 sobre el costo de los atrasos?** | [Riesgo regulatorio y costo del atraso](docs/evidencia/mentor-2-riesgo-regulatorio.md) · Vivo Santiago, Alto Las Condes 2 y data center de Cerrillos |
| **¿Qué se comprobó sobre el Costanera Center?** | [Cronología y fuentes](docs/evidencia/costanera-center.md#cronología-documentada) · [Hospital Metropolitano, polución y camas](docs/evidencia/costanera-center.md#hospital-metropolitano--motivo-sanitario-y-capacidad-observada) |
| **¿Qué mostramos al jurado?** | [MVP vigente: Chacabuco](docs/decisiones/alcance.md) · [Rúbrica del track](docs/fundamentos/track.md) · [Preguntas candidatas del Costanera](docs/evidencia/costanera-center.md#preguntas-candidatas-para-el-jurado) |
| **¿Qué sabemos de Ñuñoa y cómo se comparó?** | [Evidencia de actores](docs/evidencia/actores.md) · [Matriz de casos y puntajes](MATRIZ.md) |
| **¿Qué datos podemos usar y cómo se conectan Croma y Mistral?** | [Fuentes y brechas](docs/evidencia/fuentes.md) · [Propuesta de integración](docs/diseno/consulta-y-simulacion.md) |
| **¿Qué modelo comercial acordamos?** | [B2B2G + B2B](docs/proyecto/acta-requisitos.md#modelo-comercial-acordado) |
| **¿Qué toca hacer y quién lo toma?** | [Product backlog](docs/proyecto/product-backlog.md) · [Repartición de trabajo](docs/proyecto/reparticion-trabajo.md) |

[Índice completo de documentación](docs/README.md) · [Guía para agentes](AGENTS.md)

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
