# Repartición de trabajo · Track 02

**Propuesta para acordar al inicio del primer sprint.** El equipo evaluará si una intervención reduce la congestión en Chacabuco y qué accesos podrían recibir la cola. Los responsables llevan cada ítem hasta su criterio de aceptación y el revisor comprueba el entregable. [Alcance](../decisiones/alcance.md) · [Acta de requisitos](acta-requisitos.md) · [Backlog](product-backlog.md)

## Responsabilidades por persona

| Persona | Perfil | Responsabilidad principal | Entregable |
|---|---|---|---|
| **Juan Ignacio Rodríguez Niño** | Estudiante de Ingeniería Comercial en la UDD, con formación previa en Ingeniería Informática | Evidencia y viabilidad. Buscar fuentes oficiales con Croma, registrar qué parámetros están respaldados y determinar quién podría autorizar, operar y financiar la intervención. Usar su base técnica para revisar entradas y reproducir la demo. | Registro de fuentes y brechas, ficha ejecutiva y verificación desde un checkout limpio. |
| **Rodolfo Enrique Hidalgo Memmel** | Product & AI Designer. Estudiante de 5.º año de Ingeniería Civil Industrial en la UDD, con un año de Diseño | Diseño del experimento y lectura de resultados. Definir con el equipo el plan base, la coordinación propuesta y los criterios para detectar el traslado de colas. Diseñar la vista comparativa y conducir el relato de la demo. | Escenarios comparables, mapa con accesos afectados y guion de decisión. |
| **Diego Muñoz** | Estudiante de Informática y ayudante de prototipado en el centro de investigación C+ | Motor e integración. Implementar la red, la descarga, las colas finitas y el cálculo reproducible de métricas. Acordar con Rodolfo qué datos necesita la vista y con Juan Ignacio cómo se registra su procedencia. | Motor ejecutable, entrada versionada, resultados calculados e instrucciones de ejecución. |

## Responsables por ítem

| Ítem | Responsable | Revisor | Entrega al equipo |
|---|---|---|---|
| PB-01 · Red y fuentes | Juan Ignacio | Rodolfo | Perímetro, accesos y giros con evidencia o supuesto indicado. |
| PB-02 · Demanda y planes | Rodolfo | Diego | Planes y lista fija de viajes en el formato acordado, con fuentes revisadas por Juan Ignacio. |
| PB-03 · Motor y propagación de colas | Diego | Rodolfo | Corrida que muestra bloqueo aguas arriba y conserva la espera exterior. |
| PB-04 · Comparación base/propuesta | Diego | Juan Ignacio | Resultados reproducibles y balance de viajes. Rodolfo prepara la vista comparativa. |
| PB-05 · Sensibilidad | Rodolfo | Diego | Tabla por nivel de carga que identifica mejoras, deterioros y accesos afectados. |
| PB-06 · Ficha de terreno | Juan Ignacio | Rodolfo | Ficha de afectados, costos, permisos, responsables e incentivos con brechas explícitas. |
| PB-07 · Ensayo integrado | Rodolfo | Juan Ignacio | Demo ensayada. Juan Ignacio la reproduce desde un checkout limpio y Diego resuelve bloqueos técnicos. |

## Primera hora propuesta

**Meta:** dejar la red mínima trazada y tener identificado qué dato oficial, inferencia o supuesto alimentará cada parámetro. La ejecución posterior del caso seguirá los criterios del [backlog](product-backlog.md).

| Tiempo | Trabajo |
|---|---|
| **0–5 min** | Acordar la meta y el formato mínimo para entregar red, planes y resultados. |
| **5–45 min** | **Juan Ignacio** ubica el segundo cruce y registra fuentes, geometría y brechas. **Rodolfo** esquematiza accesos, giros y comparación base/propuesta y deja la maqueta simple de resultados. **Diego** prepara una corrida pequeña con datos de prueba para comprobar que un tramo lleno bloquea al anterior. |
| **45–55 min** | Contrastar el mapa con las fuentes, probar que los insumos tienen el formato acordado y revisar la corrida pequeña. Registrar las brechas con responsable. |
| **55–60 min** | Mostrar qué quedó listo, actualizar el backlog y elegir la meta de la próxima hora según el principal bloqueo. |

## Cierre y presentación

- **Juan Ignacio** explica el problema, las fuentes y la viabilidad en terreno.
- **Rodolfo** presenta qué decisiones se compararon, a quién beneficia cada alternativa y dónde aumenta la cola.
- **Diego** ejecuta la demo y comprueba que ambos escenarios usan los mismos viajes, destinos, horarios y horizonte. La comparación muestra demora total, colas por acceso y viajes completados o pendientes.

Si la evidencia favorece el plan base, el equipo presenta ese resultado y explica bajo qué condiciones. **Priorizar el problema. No enamorarse de la solución.** [Track y rúbrica](../fundamentos/track.md)
