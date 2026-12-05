# Fichas de los 20 casos y aplicación de la rúbrica

Este documento contiene las situaciones, opciones de intervención y lectura por caso que se habían guardado solo en una vista HTML. Para puntajes, rankings y referencias completas, usa la [matriz maestra](../../MATRIZ.md). Las propuestas son hipótesis; no son efectos medidos ni medidas aprobadas.

## #1 · San Antonio — flujo de carga en ASAT

**Situación y relevancia.** El puerto de San Antonio ya usa ASAT para ordenar el ingreso de camiones. El sistema atiende habitualmente entre 600 y 800 camiones al día. El problema aparece cuando llegan más camiones de los que el terminal puede recibir: la espera puede quedar en el acceso, en el patio o en otro punto. Es relevante porque afecta tanto el costo de la operación como la circulación alrededor del puerto.

**Opciones a comparar.**
- Cupos que cambian con la fila
- Turnos fijos por franja
- Avisos de llegada para reducir las puntas.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Los camiones pueden acumular espera antes de entrar al terminal.
- **Impacto · 35 %:** Medir espera de conductores y filas en calles vecinas.
- **Creatividad · 25 %:** Ajustar cupos al estado del acceso y compararlos con ASAT actual.
- **Funcionalidad · 25 %:** Reproducir solicitudes, turnos, ingreso y espera en patio.
- **Complejidad técnica · 15 %:** Modelar colas conectadas con capacidad de atención limitada.

**Intervención de referencia en la matriz.** Ajustar los cupos por ventana a la cola y capacidad del terminal.

**Alcance reportado.** Sin personas únicas; 600–800 atenciones de camiones/día [B].

**Importancia y actores.** Alta · logística portuaria. Puerto y operadores ASAT; alta afinidad concesional.

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [B]

## #2 · Gran Concepción — salida del puente Chacabuco

**Situación y relevancia.** La apertura anunciada del viaducto Chacabuco conecta el flujo del puente Bicentenario con el centro de Concepción. Eso abre una salida, pero los cruces que reciben esos autos tienen capacidad limitada. Si la fila baja en el puente y crece en la primera esquina, el problema cambia de lugar. Importa para miles de viajes cotidianos en la red del Gran Concepción, aunque falta medir el flujo de la nueva salida.

**Opciones a comparar.**
- Coordinar dos semáforos
- Restringir un giro en punta
- Dar prioridad puntual a buses.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** El nuevo enlace puede trasladar las filas a sus cruces de salida.
- **Impacto · 35 %:** Medir demora de pasajeros y filas en accesos receptores.
- **Creatividad · 25 %:** Coordinar los cruces como una unidad.
- **Funcionalidad · 25 %:** Repetir los mismos viajes con dos planes, ambos con el puente habilitado.
- **Complejidad técnica · 15 %:** Propagar el bloqueo entre cruces con almacenamiento limitado.

**Intervención de referencia en la matriz.** Coordinar dos cruces de salida con la nueva conexión incluida en ambos escenarios.

**Alcance reportado.** Sin aforo propio; hasta 6.000 vehículos/h punta en accesos a Juan Pablo II y Llacolén (referencia 2024) [N].

**Importancia y actores.** Media · movilidad metropolitana. MOP, MINVU y municipios; apertura próxima [C].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [C] · [N]

## #3 · San Pedro de la Paz — carga y Puente Industrial

**Situación y relevancia.** El Puente Industrial ya opera y promedió cerca de 16.800 tránsitos diarios en su primer año. Puede absorber parte de la carga que hoy usa vías urbanas de San Pedro de la Paz. La pregunta es cuántos transportistas cambiarían de ruta y si los enlaces del puente pueden recibirlos sin crear otra fila.

**Opciones a comparar.**
- Incentivo tarifario por franja
- Ventanas voluntarias para flotas
- Recomendación de ruta según colas.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** La carga usa rutas urbanas o el puente concesionado según costos y tiempos.
- **Impacto · 35 %:** Medir demora de vecinos y transportistas.
- **Creatividad · 25 %:** Ensayar incentivos por franja.
- **Funcionalidad · 25 %:** Mostrar rutas elegidas, colas y viajes pendientes con y sin incentivo.
- **Complejidad técnica · 15 %:** Modelar la elección de ruta y variar la sensibilidad al peaje.

**Intervención de referencia en la matriz.** Comparar un incentivo por franja para usar el puente con la operación actual.

**Alcance reportado.** Sin personas únicas; ~16.800 tránsitos diarios del Puente Industrial en su primer año [O].

**Importancia y actores.** Alta · carga y conexión metropolitana. Concesionaria y transportistas; peaje e incentivos medibles.

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. La calibración requiere especial atención por el esfuerzo de datos estimado.

**Fuentes del registro.** [L] · [O]

## #4 · Ruta 78 — angostamiento hacia Santiago por enlace Ruta 68

**Situación y relevancia.** Las obras de conexión entre Ruta 78 y Ruta 68 reducen espacio de circulación en un tramo hacia Santiago. Cuando el flujo de la autopista y el de una incorporación llegan juntos al estrechamiento, puede crecer tanto la fila principal como la de la rampa. El caso importa por el papel interregional de las rutas, aunque el flujo total de Ruta 68 no equivale al del enlace.

**Opciones a comparar.**
- Regular la incorporación por intervalos
- Coordinar los avisos previos
- Desplazar trabajos fuera de la punta si la obra lo permite.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** El angostamiento reduce capacidad cerca del enlace de las rutas 78 y 68.
- **Impacto · 35 %:** Medir demoras en calzada y rampa.
- **Creatividad · 25 %:** Dosificar entradas según espacio disponible.
- **Funcionalidad · 25 %:** Comparar la misma punta con y sin regulación de la rampa.
- **Complejidad técnica · 15 %:** Modelar incorporación y riesgo de que la rampa se llene.

**Intervención de referencia en la matriz.** Dosificar una incorporación según el espacio aguas abajo.

**Alcance reportado.** Sin aforo del enlace; 150.271 transacciones/día en toda la Ruta 68, primer trimestre 2026 [P].

**Importancia y actores.** Alta · conexión logística interregional. Concesiones Ruta 78 y Ruta 68; obras con fecha [I].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [I] · [P]

## #5 · Alerce, Puerto Montt — angostamiento V-50

**Situación y relevancia.** Las obras mantienen un angostamiento en la V-50 a la altura de Alerce. En hora punta, un giro lento o una fila en un acceso comercial puede bloquear parte de la capacidad que queda. El problema afecta a un corredor que conecta barrios residenciales con Puerto Montt y permite estudiar dos o tres puntos concretos.

**Opciones a comparar.**
- Restringir un giro en punta
- Ajustar el semáforo del cruce receptor
- Organizar el acceso al comercio.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** El angostamiento de la V-50 puede trabar giros y accesos en Alerce.
- **Impacto · 35 %:** Medir el efecto en autos y pasajeros de buses.
- **Creatividad · 25 %:** Restringir un giro solo durante la punta.
- **Funcionalidad · 25 %:** Repetir el escenario de obra y seguir los viajes desviados.
- **Complejidad técnica · 15 %:** Modelar capacidad reducida, giros y colas entre cruces.

**Intervención de referencia en la matriz.** Restringir un giro durante la punta y coordinar el cruce receptor.

**Alcance reportado.** 45.760 habitantes de Alerce (Censo 2017 citado); usuarios del tramo sin cuantificar [Q].

**Importancia y actores.** Media · conectividad urbana regional. SERVIU y municipio; obra en curso [A].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [A] · [Q]

## #6 · San Pedro de la Paz — colas tras incidente en Llacolén

**Situación y relevancia.** Un bus averiado en el Puente Llacolén provocó una fila que se extendió hacia San Pedro de la Paz. El episodio muestra qué pasa cuando una pista deja de operar en un cruce muy usado. Mandar vehículos a otro puente puede ayudar, siempre que su acceso tenga espacio para recibirlos.

**Opciones a comparar.**
- Desvío condicionado a capacidad
- Despacho temprano de asistencia
- Coordinación semafórica durante la recuperación.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Un incidente en Llacolén puede llevar la fila a San Pedro de la Paz.
- **Impacto · 35 %:** Medir demoras y tiempo hasta recuperar el flujo.
- **Creatividad · 25 %:** Aplicar el desvío solo si la alternativa tiene espacio.
- **Funcionalidad · 25 %:** Reproducir el mismo incidente con operación base y desvío.
- **Complejidad técnica · 15 %:** Simular pérdida temporal de capacidad y propagación de colas.

**Intervención de referencia en la matriz.** Activar un desvío temporal solo si el puente receptor tiene capacidad.

**Alcance reportado.** Hasta 6.000 vehículos/h punta en accesos a Juan Pablo II y Llacolén (referencia conjunta 2024) [N].

**Importancia y actores.** Media · resiliencia metropolitana. Operadores viales y municipio; incidente documentado [K].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [K] · [N]

## #7 · Iquique–Alto Hospicio — congestión en A-16

**Situación y relevancia.** En la A-16, los viajes diarios entre Iquique y Alto Hospicio comparten capacidad con vehículos pesados. La autoridad ya ha regulado la circulación de carga en horarios de alta demanda. El desafío es averiguar si otra regla reduce la espera total sin acumular camiones antes de la ventana o autos en el acceso alternativo.

**Opciones a comparar.**
- Ventanas de carga ajustadas a la cola
- Turnos por tipo de carga
- Avisos para distribuir entradas entre accesos habilitados.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Autos y carga compiten por capacidad en la A-16 durante la punta.
- **Impacto · 35 %:** Medir efecto en viajes intercomunales y espera de camiones.
- **Creatividad · 25 %:** Evaluar ventanas de carga que respondan a la cola.
- **Funcionalidad · 25 %:** Usar las restricciones vigentes como base y mostrar ambos accesos.
- **Complejidad técnica · 15 %:** Representar dos accesos, viajes diferidos y umbrales de activación.

**Intervención de referencia en la matriz.** Ajustar ventanas de carga a umbrales de cola sobre dos accesos.

**Alcance reportado.** Más de 5.000 vehículos/día citados en prensa local; reparto actual por acceso sin verificar [R].

**Importancia y actores.** Alta · conectividad intercomunal y carga. MTT y Vialidad; restricciones a carga documentadas [E].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. La calibración requiere especial atención por el esfuerzo de datos estimado.

**Fuentes del registro.** [E] · [R]

## #8 · Ruta 68 — cierres por peregrinación a Lo Vásquez

**Situación y relevancia.** Los cortes anunciados por la peregrinación a Lo Vásquez reservan parte de Ruta 68 para peregrinos y ciclistas. Los automovilistas deben cambiar su ruta o su hora de salida, y muchos pueden concentrarse en la misma alternativa. La asistencia prevista muestra la escala del evento, pero no indica cuántos viajes se beneficiarían de una medida puntual.

**Opciones a comparar.**
- Avisar desvíos por etapas
- Recomendar horarios de salida
- Distribuir flujos entre enlaces con capacidad.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Los cierres por Lo Vásquez concentran viajes motorizados en desvíos.
- **Impacto · 35 %:** Medir demoras y viajes pendientes durante la contingencia.
- **Creatividad · 25 %:** Escalonar avisos según capacidad receptora.
- **Funcionalidad · 25 %:** Aplicar el mismo calendario de cierres con dos estrategias de aviso.
- **Complejidad técnica · 15 %:** Simular demanda variable y respuesta al aviso con distintos supuestos.

**Intervención de referencia en la matriz.** Escalonar avisos y desvíos para reducir acumulación en un enlace.

**Alcance reportado.** 1,6 millones de peregrinos esperados para el evento; afectados por el enlace sin cuantificar [S].

**Importancia y actores.** Alta · evento masivo interregional. Concesionaria Ruta 68 y autoridades; contingencia programada [T].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. La calibración requiere especial atención por el esfuerzo de datos estimado.

**Fuentes del registro.** [I] · [S] · [T]

## #9 · Valparaíso — Av. España, corredor afectado por derrumbe

**Situación y relevancia.** Un derrumbe en Avenida España fue parte del plan de contingencia vial de Valparaíso y Viña. Cuando el corredor pierde capacidad, los buses también quedan expuestos a demoras en los cruces que reciben el desvío. La relevancia social depende de cuántos pasajeros viajan y del efecto en las calles transversales.

**Opciones a comparar.**
- Prioridad semafórica para buses
- Desvío distinto para buses y autos donde sea viable
- Ajuste coordinado de dos cruces.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Un corte o desvío en Avenida España puede atrasar buses en cruces receptores.
- **Impacto · 35 %:** Medir minutos de pasajeros y efecto transversal.
- **Creatividad · 25 %:** Dar prioridad temporal en el cruce que recibe el desvío.
- **Funcionalidad · 25 %:** Comparar el mismo flujo con verde base y prioritario.
- **Complejidad técnica · 15 %:** Modelar fases, ocupaciones supuestas y colas que limitan la prioridad.

**Intervención de referencia en la matriz.** Priorizar buses en un cruce receptor del desvío durante la contingencia.

**Alcance reportado.** Sin aforo del tramo ni pasajeros del desvío.

**Importancia y actores.** Media · corredor metropolitano. MTT, EFE y operadores de buses [H].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [H]

## #10 · Temuco — avenida Alemania

**Situación y relevancia.** Avenida Alemania está entre las vías críticas del plan de diciembre en Temuco. En horas de alta demanda, los semáforos deben repartir tiempo entre vehículos y peatones. Si un cruce recibe más autos de los que puede evacuar, la fila puede llegar al anterior y dificultar el paso de todos.

**Opciones a comparar.**
- Coordinar dos cruces
- Ajustar verde por franja
- Proteger un tiempo máximo de espera peatonal.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** En Avenida Alemania, el flujo de punta puede saturar cruces y afectar a peatones.
- **Impacto · 35 %:** Medir demora vehicular y espera peatonal.
- **Creatividad · 25 %:** Ajustar desfases con un límite de espera transversal.
- **Funcionalidad · 25 %:** Mostrar dos cruces y los resultados con igual demanda.
- **Complejidad técnica · 15 %:** Simular ciclos semafóricos y almacenamiento entre cruces.

**Intervención de referencia en la matriz.** Coordinar dos semáforos y limitar la espera transversal.

**Alcance reportado.** Sin aforo de los dos cruces ni conteo peatonal.

**Importancia y actores.** Media · capital regional. UOCT y municipio; eje crítico del plan de diciembre [D].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [D]

## #11 · Santiago — ruta 506, oferta verificable con Croma

**Situación y relevancia.** Croma ofrece frecuencias programadas para la ruta 506. El problema a verificar es si en un paradero concreto llegan dos buses juntos y después se abre una espera larga. Si ocurre, regular el intervalo puede ahorrar tiempo a quienes esperan, a cambio de unos segundos para quienes ya están a bordo.

**Opciones a comparar.**
- Retener brevemente un bus
- Regular la salida desde un punto de control
- Ajustar la regla según el intervalo con el bus siguiente.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Los buses de un mismo recorrido pueden llegar agrupados; falta verificarlo en el paradero elegido.
- **Impacto · 35 %:** Medir espera de pasajeros y demora de quienes ya viajan.
- **Creatividad · 25 %:** Retener un bus cuando el intervalo lo justifica.
- **Funcionalidad · 25 %:** Repetir las llegadas y mostrar cómo cambian los intervalos y la espera.
- **Complejidad técnica · 15 %:** Modelar embarque, detenciones y efecto sobre el bus siguiente.

**Intervención de referencia en la matriz.** Probar retención breve para espaciar buses en un paradero.

**Alcance reportado.** Sin conteo de pasajeros del paradero. Croma aporta frecuencia programada [M].

**Importancia y actores.** Media · método replicable en transporte público. DTPM y operador; Croma aporta insumos programados.

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [M]

## #12 · Osorno — angostamiento preventivo del Puente Rahue, Ruta 5

**Situación y relevancia.** Transporte Informa reportó un angostamiento preventivo hacia el norte en el sector del Puente Rahue. Con menos capacidad, la fila puede extenderse por la Ruta 5 o dificultar una incorporación. Es un corredor relevante para viajes regionales y carga, aunque falta el conteo específico del tramo.

**Opciones a comparar.**
- Dosificar la incorporación
- Adelantar la señalización de convergencia
- Ajustar acceso según la longitud de fila.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** El angostamiento del Puente Rahue reduce la capacidad y puede afectar una incorporación.
- **Impacto · 35 %:** Medir demora del corredor y del acceso lateral.
- **Creatividad · 25 %:** Coordinar la incorporación con el estrechamiento.
- **Funcionalidad · 25 %:** Repetir el flujo base y mostrar ambas colas.
- **Complejidad técnica · 15 %:** Modelar capacidad reducida, prioridad y almacenamiento de la rampa.

**Intervención de referencia en la matriz.** Coordinar la incorporación cercana con señalización previa al estrechamiento.

**Alcance reportado.** Sin aforo del puente en la restricción.

**Importancia y actores.** Alta · continuidad de Ruta 5; efecto local por confirmar. Vialidad y operador del tramo; restricción documentada [A].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [A]

## #13 · La Serena — obras en Cuatro Esquinas

**Situación y relevancia.** En Cuatro Esquinas se reportaron obras y retrasos en La Serena. Cuando cambia la capacidad de un tramo, los conductores pueden buscar rutas por cruces residenciales que no reciben ese volumen normalmente. El caso permite estudiar cuánto mejora el corredor y cuánto empeoran los accesos vecinos.

**Opciones a comparar.**
- Ajustar el verde durante la obra
- Ordenar giros en un cruce receptor
- Comparar dos rutas de desvío.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Las obras en Cuatro Esquinas pueden cargar los cruces vecinos.
- **Impacto · 35 %:** Medir demora y pendientes en el tramo y los desvíos.
- **Creatividad · 25 %:** Redistribuir verde según la cola observada.
- **Funcionalidad · 25 %:** Comparar planes con la misma configuración de obra.
- **Complejidad técnica · 15 %:** Simular fases y colas que bloquean tramos aguas arriba.

**Intervención de referencia en la matriz.** Redistribuir el verde según las colas del tramo intervenido.

**Alcance reportado.** Sin aforo de obra ni conteo por desvío.

**Importancia y actores.** Media · movilidad urbana regional. SERVIU; ejecución y retrasos documentados [F].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [F]

## #14 · Temuco–Padre Las Casas — puentes del Cautín en punta

**Situación y relevancia.** El plan de diciembre en La Araucanía identifica los puentes del Cautín y prevé coordinación con Bomberos. Si un vehículo de emergencia se acerca en punta, liberar un cruce puede acortar su paso y al mismo tiempo dejar una cola en otra dirección. La simulación permite medir tanto la respuesta como la recuperación.

**Opciones a comparar.**
- Priorizar un cruce al detectar el despacho
- Despejar dos cruces en secuencia
- Probar distintos tiempos de retorno al plan normal.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** En punta, las filas en accesos al Cautín pueden demorar vehículos de emergencia.
- **Impacto · 35 %:** Medir tiempo de paso y recuperación para el resto de los usuarios.
- **Creatividad · 25 %:** Activar prioridad temporal en cruces seleccionados.
- **Funcionalidad · 25 %:** Repetir el mismo despacho y la misma demanda con y sin prioridad.
- **Complejidad técnica · 15 %:** Modelar activación, despeje y retorno a las fases normales.

**Intervención de referencia en la matriz.** Probar prioridad semafórica temporal para vehículos de emergencia y posterior recuperación.

**Alcance reportado.** Sin conteo de usuarios ni despachos de emergencia del tramo.

**Importancia y actores.** Media · acceso de emergencias. UOCT y Bomberos; coordinación prevista en plan regional [D].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. La calibración requiere especial atención por el esfuerzo de datos estimado.

**Fuentes del registro.** [D]

## #15 · Valparaíso — Av. Altamirano, socavón

**Situación y relevancia.** El socavón en Avenida Altamirano obligó a considerar desvíos en Valparaíso. El problema práctico es que dos cruces cercanos pueden quedar conectados por una fila: cuando el segundo se llena, el primero tampoco puede descargar. Importa para quienes usan el acceso habitual y para las calles que reciben el tráfico.

**Opciones a comparar.**
- Coordinar dos semáforos
- Restringir un giro que bloquea la descarga
- Distribuir el desvío según espacio disponible.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** El socavón de Altamirano deriva tráfico a calles con capacidad limitada.
- **Impacto · 35 %:** Medir demora del desvío y filas en calles receptoras.
- **Creatividad · 25 %:** Coordinar dos cruces para evitar que una fila tape al otro.
- **Funcionalidad · 25 %:** Comparar el mismo cierre con dos planes semafóricos.
- **Complejidad técnica · 15 %:** Modelar bloqueo entre cruces y recuperación.

**Intervención de referencia en la matriz.** Coordinar dos cruces de la vía de desvío para evitar bloqueo aguas abajo.

**Alcance reportado.** Sin aforo del desvío.

**Importancia y actores.** Local · acceso urbano. MTT y municipio; plan por contingencia [H].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [H]

## #16 · Viña del Mar — intervenciones en Agua Santa

**Situación y relevancia.** Agua Santa aparece entre los sectores con intervenciones viales del plan de Valparaíso y Viña. Una obra puede concentrar la demanda en un giro que normalmente recibe menos tráfico. Darle más verde puede reducir su fila y aumentar la espera de otros movimientos, que es el intercambio que conviene medir.

**Opciones a comparar.**
- Fase temporal para el giro dominante
- Ajuste por horario
- Restricción puntual si existe un acceso alternativo.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Las obras en Agua Santa pueden concentrar un giro y alargar la cola de entrada.
- **Impacto · 35 %:** Medir ahorro en el giro y demora de los movimientos que ceden verde.
- **Creatividad · 25 %:** Dar una fase temporal al giro dominante.
- **Funcionalidad · 25 %:** Comparar fases bajo la misma demanda y cierre.
- **Complejidad técnica · 15 %:** Modelar conflictos de giro y límites de verde.

**Intervención de referencia en la matriz.** Probar una fase especial para el viraje dominante durante la obra.

**Alcance reportado.** Sin aforo del viraje ni conteo transversal.

**Importancia y actores.** Media · acceso a Viña del Mar. MTT y municipio; intervención vial documentada [H].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [H]

## #17 · Viña del Mar — Puente Capuchinos, reparación

**Situación y relevancia.** La reparación del Puente Capuchinos fue incluida en el plan de mitigación. Primero hay que confirmar si la obra permite circulación parcial y en qué sentidos. Si deja paso alternado, el problema es decidir cuánto tiempo dar a cada lado y cómo cambiar de sentido sin dejar vehículos dentro del tramo.

**Opciones a comparar.**
- Turnos fijos por dirección
- Turnos según cola
- Comparar con un desvío señalizado si corresponde.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** La reparación de Capuchinos puede reducir la capacidad; hay que confirmar el esquema de obra.
- **Impacto · 35 %:** Medir espera y fila en ambos sentidos.
- **Creatividad · 25 %:** Si hay alternancia, ajustar turnos según las colas.
- **Funcionalidad · 25 %:** Comparar turnos fijos y adaptativos con el mismo flujo.
- **Complejidad técnica · 15 %:** Modelar vaciado del tramo antes de invertir el paso.

**Intervención de referencia en la matriz.** Alternar flujos según cola, si el esquema de obra requiere paso alternado.

**Alcance reportado.** Sin aforo por sentido; configuración de obra por confirmar.

**Importancia y actores.** Local · conexión urbana. Mandante de la obra y municipio; reparación anunciada [H].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [H]

## #18 · Iquique — cargas sobredimensionadas hacia Alto Hospicio

**Situación y relevancia.** Un operativo reciente trasladó 16 cargas sobredimensionadas desde el puerto de Iquique hacia Alto Hospicio. Es un ejemplo concreto para estudiar cómo una salida en grupo ocupa capacidad temporalmente. El alcance directo se mide durante el operativo y depende del tránsito que coincide con él.

**Opciones a comparar.**
- Separar el convoy en grupos
- Liberar el grupo siguiente cuando baje la cola
- Comparar horarios con distinta demanda.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Las cargas sobredimensionadas pueden interrumpir el flujo normal hacia Alto Hospicio.
- **Impacto · 35 %:** Medir demora de los viajes durante el operativo.
- **Creatividad · 25 %:** Liberar grupos solo cuando la cola se recupere.
- **Funcionalidad · 25 %:** Repetir el mismo convoy con otra pauta de salida.
- **Complejidad técnica · 15 %:** Simular llegadas por grupos y recuperación de capacidad.

**Intervención de referencia en la matriz.** Liberar convoyes por grupos según la recuperación de la cola.

**Alcance reportado.** 16 camiones en el operativo del 3 de diciembre; demás usuarios sin conteo [G].

**Importancia y actores.** Media · continuidad de carga especial. Puerto de Iquique y MOP; operativo observado [G].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. La calibración requiere especial atención por el esfuerzo de datos estimado.

**Fuentes del registro.** [G]

## #19 · Valparaíso — obras en Carampangue

**Situación y relevancia.** Las obras en Carampangue cambian cómo se accede al sector. Una hipótesis por verificar es que los repartos se concentren en las pocas zonas donde todavía se puede detener un vehículo. Si eso pasa, ordenar las entregas podría reducir bloqueos para vecinos, comercios y otros usuarios de la calle.

**Opciones a comparar.**
- Ventanas reservables de descarga
- Señalizar una zona cercana de detención breve
- Escalonar entregas con comercios.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Las obras de Carampangue pueden concentrar entregas cerca de un acceso restringido.
- **Impacto · 35 %:** Medir espera de repartidores y congestión de la cuadra receptora.
- **Creatividad · 25 %:** Asignar ventanas de carga según capacidad de la calle.
- **Funcionalidad · 25 %:** Mantener todos los pedidos y contabilizar los diferidos.
- **Complejidad técnica · 15 %:** Modelar ocupación del espacio de carga y sus efectos sobre el flujo.

**Intervención de referencia en la matriz.** Probar ventanas de abastecimiento durante el cierre parcial de la red local.

**Alcance reportado.** Sin conteo de entregas ni residentes expuestos.

**Importancia y actores.** Local · acceso a comercios y servicios. Municipio y comercios; obras documentadas [H].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [H]

## #20 · Coquimbo — acceso puente Peñaflor con corte reportado

**Situación y relevancia.** El reporte de corte en el acceso a Peñaflor plantea un problema de continuidad para viajes locales. Antes de modelar hay que reconfirmar el estado del camino y si existe un desvío utilizable. La pregunta es cuántos viajes pueden recuperarse y cuánta espera aparece en esa alternativa.

**Opciones a comparar.**
- Habilitación por etapas si es autorizable
- Desvío con control de capacidad
- Prioridad de paso para servicios esenciales.

**Rúbrica aplicada al caso.**
- **Problema que evalúa la ficha:** Un corte en el acceso a Peñaflor puede interrumpir viajes locales.
- **Impacto · 35 %:** Medir viajes recuperados y demora de la alternativa.
- **Creatividad · 25 %:** Evaluar una apertura por etapas si existe un desvío utilizable.
- **Funcionalidad · 25 %:** Comparar configuraciones con las mismas solicitudes.
- **Complejidad técnica · 15 %:** Simular conectividad y capacidad de la alternativa bajo distintas demandas.

**Intervención de referencia en la matriz.** Probar desvío por etapas con apertura parcial, si existe una alternativa habilitable.

**Alcance reportado.** Sin cifra local de personas aisladas o viajes recuperables.

**Importancia y actores.** Local · continuidad de acceso. Vialidad y comunidad local; estado debe reconfirmarse [J].

**Control de efectos.** Comparar con la misma demanda; medir demora total, filas por acceso y viajes pendientes. La mejora local puede trasladar una cola. Confirmar los datos y las condiciones de implementación.

**Fuentes del registro.** [J]

## Cómo usar estas fichas

- La situación formula el problema que habría que verificar en terreno.
- Los cuatro criterios explican cómo podría responder la alternativa a la rúbrica oficial; son una evaluación cualitativa, no puntajes.
- Las opciones son caminos iniciales para comparar, no una recomendación de implementación sin datos.
- Las referencias entre corchetes se resuelven en la sección Fuentes de [MATRIZ.md](../../MATRIZ.md).
