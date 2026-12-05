# Decisión de alcance

**Alcance cerrado para la hackathon:** Chacabuco, Gran Concepción. La evidencia de tránsito proviene de publicaciones oficiales localizadas o extraídas con Croma. La demo puede completarse con supuestos explícitos donde falten insumos operativos. [Fuentes y brechas](../evidencia/fuentes.md)

**Problema.** Determinar en qué condiciones el flujo del enlace Bicentenario–Chacabuco satura los cruces receptores y hace retroceder la cola al viaducto o la desplaza a una transversal.

**Experimento.** Modelar el acceso desde el viaducto hacia Concepción, Arturo Prat–Chacabuco y el siguiente cruce receptor sobre Chacabuco, incluidos sus accesos transversales. Fijar la identificación del segundo cruce en la configuración a partir de la cartografía oficial. Mantener el enlace abierto en ambas corridas y comparar un plan base explícito con una sola variante de coordinación semafórica. Usar los mismos viajes y el mismo horizonte en cada par. Evaluar demora total, colas por acceso y viajes completados o pendientes. La propuesta puede quedar descartada si traslada la cola o empeora la operación. [Acta de requisitos](../proyecto/acta-requisitos.md)

**Contingencia de datos.** Si falta demanda local o programación oficial, usar una demanda sintética y un plan base de referencia rotulados como supuestos. Explorar pares de escenarios con cargas crecientes y reportar condiciones de mejora o deterioro dentro del rango probado. El caso sigue siendo Chacabuco.

## Ideas de Rodolfo

| Idea | Decisión |
|---|---|
| #1 Obras y desvíos | Extensión para un municipio, una constructora o la CChC. Avenida España es un antecedente de contingencia. |
| #2 Interfaz autopista–ciudad | Problema base. Modelar dónde desemboca el flujo y cuánto espacio hay para almacenarlo. |
| #3 Coordinación semafórica | Intervención principal. Comparar una regla propia contra un plan base explícito. |
| #4 Corredor Fluido | Extensión si se consiguen datos de buses y pasajeros. Red Movilidad de Croma es útil en Santiago. |
| #5 Curbside OS | Módulo futuro para detenciones y bahías urbanas. Patios y portones logísticos requieren otras reglas operativas. |
| #6 IMIV y retorno social | Insumo para ficha económica y discusión técnica. No se promete automatizar ni acreditar un IMIV. |

## Antecedentes de la selección

La matriz anterior separa [impacto social e industrial](../../MATRIZ.md). El enfoque social hace visible el beneficio a pasajeros y vecinos, pero exige demanda y ocupación defendibles. El industrial permite identificar operador, costo e incentivo, pero debe mostrar que no deja una fila exterior mayor y debe comparar contra la operación actual. La elección prioriza evidencia y factibilidad sobre el volumen de titulares.

| Comparación editorial de tres finalistas | Datos y calibración 35 % | Decisión 25 % | Demo 25 % | Croma documental 15 % | Total |
|---|---:|---:|---:|---:|---:|
| Chacabuco | 3,5 | 4,8 | 4,6 | 2,4 | 3,9 |
| ASAT | 3,2 | 4,9 | 4,3 | 2,8 | 3,8 |
| Avenida España | 3,1 | 4,5 | 3,7 | 2,2 | 3,5 |

Estos puntajes son un criterio de priorización, no mediciones. Avenida España queda como contingencia porque el derrumbe condiciona la historia principal. La redistribución de carga en Puente Industrial es otro caso, distinto de ASAT.

**Fuera del MVP:** ASAT, El Cortijo, Rancagua–Machalí y Avenida España como casos adicionales, selección automática de cualquier calle de Chile, optimización comunal, predicción exacta de desvíos de Waze, telemetría en vivo, construcción de un editor 3D y generación automática de expedientes. Retomar si la comparación local ya funciona y existe una necesidad o datos para extenderla.
