# Acta de requisitos · Track 02

**Propósito.** Evaluar el riesgo de saturación y traslado de colas al recibir el flujo del enlace Bicentenario–Chacabuco. El equipo podrá determinar si la coordinación propuesta merece revisión en terreno, bajo qué demanda y qué accesos se perjudican.

**Principio.** Priorizar el problema. No enamorarse de la solución. Cuando exista evidencia clara de una necesidad, avanzar. Si los resultados favorecen el plan base, conservar esa conclusión en la demo.

**Acuerdos de trabajo.** El [alcance](../decisiones/alcance.md) fija el caso, perímetro, intervención y exclusiones. Las [fuentes de datos](../evidencia/fuentes.md) sustentan el diagnóstico documental y establecen qué se puede usar y con qué límites. La demo se desarrolla con esa evidencia sin depender de entrevistas o acceso privado. La factibilidad en terreno se informa en la ficha con base en lo publicado y con pendientes explícitos.

## Modelo comercial acordado

- **B2B2G.** El cliente inicial es un mandante privado, una constructora o una consultora con una decisión que debe discutir con una autoridad pública. El privado compra la comparación y usa sus resultados para preparar el diseño, una propuesta o un expediente. La autoridad conserva la revisión y las aprobaciones que correspondan. [SEIM](https://www.chileatiende.gob.cl/fichas/100450/1/pdf#page=1)
- **B2B.** El mandante, operador o consultora usa la evaluación para una decisión interna, como elegir un acceso, organizar las etapas de una obra o decidir qué datos levantar antes de invertir.
- **B2G directo.** Se evalúa caso a caso según la necesidad, el presupuesto y la capacidad de implementación de cada territorio.

**Primera oferta a validar.** Piloto pagado para un proyecto y una decisión concreta. Entrega dos alternativas comparadas, los efectos sobre el entorno, fuentes y brechas. La disposición a pagar queda por validar con un caso real.

## Requisitos y aceptación

| ID | Requisito | Criterio de aceptación |
|---|---|---|
| R1 | Configurar la red y sus insumos | La red incluye ambos cruces y sus accesos, giros, capacidad y almacenamiento finitos. Cada entrada tiene unidad, período o vigencia, alcance y procedencia. |
| R2 | Comparar planes en igualdad de condiciones | Cada par usa la misma lista de viajes, horas solicitadas, destinos, red y horizonte. La única diferencia es el plan semafórico. La configuración y cualquier semilla quedan guardadas. |
| R3 | Representar propagación de colas | Un tramo lleno impide la descarga desde aguas arriba. La simulación conserva las solicitudes que esperan fuera de la red. |
| R4 | Medir efectos totales y locales | Para ambos planes se muestra demora acumulada (veh·min, incluida espera exterior hasta el corte), cola máxima por acceso (vehículos) y completados o pendientes al mismo corte. Completados más pendientes igualan los viajes solicitados. Se indica si una cola empeora en otro acceso o alcanza el tramo anterior. |
| R5 | Evaluar sensibilidad cuando falten datos operativos | Ejecutar ambos planes con cargas baja, media y alta, declaradas como supuestos. Reportar en qué casos la propuesta mejora o empeora. Acotar un cambio de resultado entre cargas ensayadas cuando aparezca. |
| R6 | Entregar una demo reproducible y una ficha de terreno | El repo incluye instrucciones, entradas y resultados verificables. La ficha indica afectados, viabilidad, autoridad, operador, quién pagaría, costos de referencia e incentivos de operación o concesión cuando apliquen. Indica permisos y costos sin confirmar. |

**Cierre de entrega.** Mostrar un par de corridas reproducible desde un checkout limpio y verificar sus métricas y balance de viajes. Si faltan aforos, fases o colas observadas, presentar los resultados como escenarios condicionados por los supuestos. [Track y rúbrica](../fundamentos/track.md)

**Cadencia.** Sprints de 60 minutos. Al cierre de cada hora, revisar el incremento y la evidencia, actualizar el backlog y acordar la meta del siguiente sprint. [Product backlog](product-backlog.md)
