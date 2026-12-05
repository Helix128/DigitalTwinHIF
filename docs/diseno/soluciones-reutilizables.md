# Soluciones reutilizables, en simple

La herramienta recibe un tramo de calles, los viajes que llegan y las reglas de operación. Ejecuta esos mismos viajes con dos planes, y permite ver dónde baja la espera y dónde puede crecer una fila. No predice por sí sola todos los caminos de Chile: cada lugar necesita su propia geometría, demanda y reglas verificadas.

## Usos posibles

| Uso | Quién lo podría usar | Qué se puede cambiar | Datos mínimos |
|---|---|---|---|
| Planificar el tránsito mientras hay obras | MTT y UOCT; municipios, constructoras y CChC | Etapas y horarios de cierre, giros permitidos, tiempos semafóricos, desvíos | Pistas y giros por etapa, aforo por acceso, fases y una observación de colas en hora punta |
| Evaluar un acceso nuevo o modificado | MTT, MOP y municipios; desarrolladores y constructoras | Coordinación de dos semáforos, giro restringido en punta, apertura gradual | Plano del acceso, capacidad de los cruces y un rango de demanda; después, conteos para contrastar la proyección |
| Coordinar la llegada de camiones | Terminales, constructoras y concesionarias; municipios | Cupos por franja, regla de ingreso según ocupación, avisos a flotas | Llegadas deseadas, capacidad del patio, ritmo de atención y regla vigente de asignación |
| Dar prioridad a buses o emergencias | MTT y UOCT; municipios y operadores | Extender o adelantar verde, activar prioridad según la cola transversal | Fases semafóricas, llegadas de vehículos y colas; para medir minutos de pasajeros, ocupación observada o rangos explícitos |

## Dónde probarlo primero

La decisión vigente es modelar Chacabuco y los primeros cruces receptores, con el enlace abierto en ambas corridas. La comparación prueba un plan base y una coordinación propuesta, con idénticos viajes. Este diseño responde a la pregunta de si un acceso ahorra tiempo o devuelve la fila hacia el viaducto. Confirmar el cruce candidato y conseguir datos de operación antes de atribuir beneficios locales. [Decisión y condiciones](../decisiones/alcance.md) · [Datos pendientes](../evidencia/finalistas.md)

El enfoque de obras viales también puede ser valioso para MTT, UOCT, constructoras y CChC. Avenida España fue un primer ejemplo considerado para probar cierres, desvíos y cruces receptores; queda como antecedente de contingencia, no como caso central. La misma configuración de red permite comparar cada etapa de una obra o cargar otro lugar.

ASAT, en San Antonio, sirve para el módulo de camiones solo si se obtiene la regla de operación vigente y registros de llegadas, liberaciones e ingresos. Debe contarse también la espera en la calle, en el patio y la carga que queda para después. [Evaluación de ASAT](../evidencia/finalistas.md)

Un acceso configurable también podría servir para terminales, hospitales y centros comerciales: cada uno requiere su propia red, demanda y reglas de entrada. Chacabuco es la demo principal actual; El Cortijo puede ser una segunda configuración ilustrativa si alcanza el tiempo y se declaran sus supuestos.

## Quién gana valor con la herramienta

| Actor | Decisión que podría informar |
|---|---|
| MTT, UOCT y municipios | Revisar efectos en la red, colas vecinas y usuarios antes de ajustar la operación. |
| Constructoras | Comparar alternativas de desvío y tránsito temporal antes de presentar o ejecutar un plan de obra. |
| CChC | Facilitar que sus socios comparen planes de obra con medidas y resultados legibles. |
| MOP, desarrolladores y concesionarias | Evaluar accesos, fases de apertura, capacidad receptora y costos dentro de su ámbito contractual. |
| Operadores de buses, terminales y flotas | Probar reglas operativas y ver su efecto en usuarios y esperas externas. |

La herramienta no concede permisos ni reemplaza el diseño de ingeniería. Cada ficha debe confirmar quién autoriza, opera y paga, además del incentivo de cada actor para aplicar la alternativa.

## Qué significan las fuentes

- **Croma** puede ayudar a localizar normativa, organismos y antecedentes. El catálogo revisado no mostró conectores directos para aforos UOCT, telemetría ASAT, contratos MOP/DGC ni adjudicaciones de ChileCompra.
- **SECTRA, UOCT, operadores y conteos en terreno** son rutas para buscar geometría, viajes, fases y colas. Cada fuente tiene distinta fecha y resolución; una encuesta origen-destino no reemplaza un aforo por giro.
- **Costos de aplicación** requieren partidas comparables, cotizaciones, contrato y fecha. Encontrar una norma en Croma no establece cuánto cuesta una señal, quién debe pagarla o qué permiso aplica en el sitio.

El catálogo consultado y las brechas están descritos en [fuentes y límites](../evidencia/fuentes.md). La ficha de cada piloto debe aclarar quién autoriza, quién opera, quién paga y qué incentivo tiene para hacerlo.
