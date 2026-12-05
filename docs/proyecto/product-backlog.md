# Product backlog · Chacabuco

Orden inicial de trabajo para entregar el [acta de requisitos](acta-requisitos.md). Cada fila es seleccionable o divisible al planificar. La columna de aceptación indica qué evidencia permite cerrar el ítem.

| Orden | ID | Ítem | Requisito | Depende de | Aceptación | Estado |
|---:|---|---|---|---|---|---|
| 1 | PB-01 | Fijar red mínima con fuentes oficiales | R1 | — | Primer y segundo cruce identificados, accesos y giros trazados, longitudes con fuente y parámetros faltantes registrados. | Pendiente |
| 2 | PB-02 | Fijar demanda y planes comparables | R1, R2 | PB-01 | Lista de viajes por hora y destino, horizonte, plan base y variante guardados. Cada supuesto queda justificado. | Pendiente |
| 3 | PB-03 | Ejecutar una corrida con colas y capacidad finitas | R3 | PB-01, PB-02 | Un caso pequeño demuestra que un tramo lleno bloquea el anterior y que se conserva la espera exterior. | Pendiente |
| 4 | PB-04 | Ejecutar y verificar el par base/propuesta | R2, R4 | PB-03 | Comparación calculada con balance de viajes, demora y cola máxima por acceso. Se puede comprobar si la fila se propaga o se traslada. | Pendiente |
| 5 | PB-05 | Medir sensibilidad a la demanda | R5 | PB-04 | Cada nivel reutiliza los mismos viajes dentro de su par. La tabla de resultados identifica bajo qué cargas conviene la propuesta. | Pendiente |
| 6 | PB-06 | Preparar ficha de terreno | R6 | PB-01, PB-04 para conclusiones | Ficha con afectados, costos, permisos, actores e incentivos, con fuentes oficiales y brechas rotuladas. La búsqueda puede comenzar junto con PB-01. | Pendiente |
| 7 | PB-07 | Integrar y ensayar la demo | R6 | PB-04, PB-05 si aplica, PB-06 | Otra persona reproduce la comparación desde un checkout limpio siguiendo las instrucciones. | Pendiente |

## Sprints de 60 minutos

- **Primera meta sugerida:** dejar trazado el perímetro de Chacabuco y registrar qué parámetros vienen de fuentes oficiales y cuáles requieren supuestos. El equipo confirma la meta y selecciona el trabajo al iniciar.
- **Inicio:** acordar una meta verificable, elegir ítems que quepan en la hora y asignar responsables.
- **Cierre:** mostrar el incremento, enlazar la evidencia o commit, actualizar estados y devolver lo pendiente al backlog. Reordenar según datos, bloqueos y valor, y elegir en ese momento la meta de la hora siguiente.

Registro por sprint: `hora | meta | ítems y responsables | resultado o evidencia | bloqueo o decisión | siguiente meta`.
