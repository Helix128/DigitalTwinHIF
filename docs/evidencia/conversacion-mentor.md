# Conversación con el mentor · riesgo territorial e inversión

Nota para el agente principal y el equipo de DigitalTwinHIF. Recoge el relato del equipo sobre la conversación con el mentor, la revisión posterior y las ideas de producto que surgieron. La [decisión de alcance](../decisiones/alcance.md) es la referencia vigente del MVP.

## Relato del equipo

### Costanera Center y densificación

El mentor usó el Costanera Center para explicar que la viabilidad de un proyecto puede depender de la capacidad del entorno. Según su relato, habría oficinas sin ocupar porque, ante un terremoto u otra catástrofe, evacuar a tantas personas podría saturar la zona y faltarían lugares seguros para recibirlas. Recordó que a un interlocutor cuyo nombre sonaba como «Boschmann» le habrían dicho que para llenar el complejo se requerían puentes, carreteras o desvíos. Describió el diseño original como de unas seis torres, además del mall, y planteó que se podían habilitar algunas sin poder operar todas simultáneamente. También mencionó su tamaño en el contexto latinoamericano.

La lección que quiso transmitir fue usar antecedentes de capacidad vial, evacuación, ocupación y densificación antes de decidir. Propuso aplicar la misma mirada a conjuntos de alta densidad que en la conversación se llamaron «guetos verticales». Las afirmaciones sobre evacuación como causa de vacancia, número original de torres, récord de altura, identidad del interlocutor y obras exigidas en esos términos son parte del relato. Su corroboración queda pendiente.

### Datos consultables para tomar decisiones

- Un proyecto grande cruza muchas variables sociales, ambientales, de movilidad, permisos y costos. El mentor mencionó como orden de magnitud que podría gastarse un 10% de la inversión en ingeniería. La cifra quedó como ejemplo de la conversación, sin verificación ni aplicación general.
- Su ejemplo fue subir un archivo como `costanera center.pdf`, ubicar el proyecto y preguntar qué cambia por construirlo allí, qué factores condicionan su viabilidad, cuáles son sus riesgos y qué costos podrían aparecer. La ambición era consultar información pública con una pregunta formulada desde el proyecto y recibir una evaluación con criterio de inversión.
- La metáfora fue «hacer la pega de una consultora entera con una pura query». La utilidad que buscaba era aclarar decisiones y evitar errores caros por falta de información antes de comprometer dinero.
- El equipo comentó que otro grupo explora algo parecido, juntar fuentes públicas y hacerlas consultables. Es un antecedente de conversación. Su producto y cobertura no se verificaron.

### Quién lo usaría

- **B2G.** El mentor señaló que las capacidades y los recursos de cada municipio son variables. Mencionó Lo Barnechea y Las Condes como ejemplos en su contraste con comunas de menor presupuesto. Se registra como su percepción. El número de recursos o la comuna por sí solos no permiten calificar el profesionalismo de sus equipos.
- **B2B que vende al Estado o necesita su autorización.** Una empresa que prepara una propuesta, inversión o expediente podría usar la herramienta para identificar requisitos, riesgos y obras sobre las que tendrá que decidir temprano.
- **Comercio pequeño.** Mencionó a la señora Juanita que busca un local para una panadería y a don Luis que quiere ubicar un letrero visible. También usó Andalué frente a Coronel como hipótesis de dónde podría funcionar un comercio de lujo. Ubicación, flujo, visibilidad, gasto y competencia requieren fuentes e hipótesis propias. Un indicador territorial agregado o un resultado electoral no describe la conducta de cada residente.
- Recordó **DataChile** como ejemplo de consulta territorial de características socioeconómicas, nivel educacional, ingresos y resultados electorales, según el nivel geográfico que permita la fuente. Pidió buscar equivalentes vigentes.

## Revisión posterior en la conversación

Las búsquedas por web y Croma apuntaron a fuentes con propósitos distintos.

| Fuente | Uso y límites |
|---|---|
| [Diario Financiero sobre la recepción del Costanera Center](https://www.df.cl/empresas/retail/gobierno-y-providencia-crean-mesa-de-trabajo-para-destrabar-recepcion) · [Valorización de mitigaciones](https://www.df.cl/empresas/retail/dictuc-fija-en-us-50-millones-compensaciones-del-costanera-center) | La prensa documenta recepción parcial de oficinas, mitigaciones viales vinculadas al EISTU y un encargo municipal al Dictuc para valorizar obras realizadas y pendientes. Esto respalda que las condiciones viales incidieron en la habilitación. No establece que la evacuación sísmica causara vacancia. Para una reconstrucción completa se requieren expedientes, resoluciones y antecedentes de ocupación y evacuación. |
| [Observatorio Público](https://observatoriopublico.cl/datos/) | El equivalente más directo a DataChile encontrado en la revisión para explorar y descargar indicadores comunales y regionales. Integra fuentes como Censo, CASEN, SINIM y SERVEL. Registrar emisor, fecha, unidad y agregación. |
| [Visualizador geográfico del INE](https://visualizador.ine.gob.cl/) · [Censo 2024 a nivel de manzana](https://censo2024.ine.gob.cl/ine-publica-bases-de-datos-a-nivel-de-manzana-y-cartografia-del-censo-de-poblacion-y-vivienda-2024/) · [Estimaciones comunales CASEN](https://observatorio.ministeriodesarrollosocial.gob.cl/storage/docs/pobreza-comunal/2024/Estimaciones_SAE_2024.pdf) | Población, vivienda y cartografía a la escala publicada. La pobreza estimada a nivel comunal no permite inferir el ingreso por manzana o cuadra. |
| [IDE CIT](https://ide.cit.uai.cl/inicio) | Catálogo y visor de capas espaciales. Revisar cobertura, resolución y vigencia de cada capa antes de cruzarlas. |
| [Mapa de proyectos del SEA](https://sig.sea.gob.cl/mapadeproyectos/) · [SEIM](https://www.chileatiende.gob.cl/fichas/100450/1/pdf#page=1) | El SEA permite localizar proyectos sometidos a evaluación ambiental. El SEIM gestiona la categorización de proyectos y la evaluación de informes de mitigación de impacto vial. Sirven para buscar expedientes, antecedentes y precedentes. |

La revisión ampliada está en el [expediente histórico del Costanera Center](costanera-center.md), con la RCA, los antecedentes hospitalarios y la consulta reproducible al REM-20.

## Implicancias propuestas para DigitalTwinHIF

**Problema primero.** Antes de comprometer presupuesto, un equipo necesita saber si un acceso, ubicación o diseño puede quedar condicionado por su impacto en el entorno. El primer usuario propuesto es un equipo de desarrollo inmobiliario, de infraestructura o una consultora que debe decidir si avanza, rediseña o encarga un levantamiento específico. La elección de local comercial y la visibilidad de un letrero quedan como hipótesis para otros productos o etapas.

**Propuesta a probar.** Entrada inicial con documento, ubicación y pregunta del proyecto. Salida con riesgos y condicionantes respaldados por fuentes, brechas de información y una comparación concreta donde existan datos o supuestos defendibles. Cada resultado debe mostrar procedencia, fecha, unidad, escala y si se trata de evidencia, estimación o supuesto. Para riesgos sísmicos y evacuación se necesitarían insumos específicos de ocupación, rutas, aforos y zonas seguras.

**Utilidad y diferenciación.** Un buscador territorial reduce el tiempo de levantar antecedentes. La apuesta del equipo es mostrar qué decisión cambia al comparar alternativas. La promesa inicial defendible es detectar antes qué riesgo exige rediseñar o encargar un estudio. Las conclusiones de viabilidad, los costos y las aprobaciones formales requieren los antecedentes y revisiones que correspondan.

**Aplicación al track.** Chacabuco puede demostrar esa utilidad en una sola decisión. Con el enlace habilitado y los mismos viajes, horarios, destinos y horizonte, comparar un plan semafórico base y una variante. Mostrar demora total, colas por acceso, viajes completados o pendientes y si la cola retrocede al viaducto o se traslada a una transversal. El PDF y la consulta territorial quedan como visión de producto. El entregable de hackathon sigue definido por el [acta](../proyecto/acta-requisitos.md) y el [track](../fundamentos/track.md).
