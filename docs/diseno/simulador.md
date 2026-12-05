# Simulador reutilizable de accesos

La idea tipo Trackmania es cargar un mapa preparado, editar pocas reglas y volver a correrlo. La geometría permite dibujar la red. Para que los resultados signifiquen algo se necesitan demanda, capacidad, reglas y una revisión de conexiones. Cada nuevo tramo necesita su propia configuración y evidencia.

## Separación del diseño

| Parte | Responsabilidad |
|---|---|
| Dominio | Accesos, cruces, giros, capacidad y almacenamiento finito, viajes y planes. |
| Simulación | Leer una configuración, ejecutar ambas corridas y calcular resultados. Una cola llena debe impedir que el tramo anterior descargue. |
| Interfaz | Seleccionar red y escenario, editar parámetros visibles y mostrar colas y resultados. Un mapa 2D es suficiente. |
| Datos | Geometría, demanda, operación, fuentes y procedencia. Un dato importado o supuesto queda etiquetado. |

**Configuración mínima por caso:** versión de la red, pistas y sentidos, movimientos permitidos, capacidad y espacio de fila, fases o regla del acceso, archivo de viajes con hora y destino, horizonte y procedencia de cada entrada. Los costos y permisos viajan en la ficha, separados de los cálculos físicos de tránsito.

## Demo propuesta

1. Cargar Chacabuco con la salida del viaducto y dos cruces receptores. Confirmar Arturo Prat–Chacabuco.
2. Mostrar plan base y coordinación propuesta. Mantener el viaducto habilitado en ambos y conservar los mismos viajes, horarios de entrada y destinos.
3. Comparar demora total, cola máxima por acceso y completados frente a pendientes al mismo minuto de corte. Identificar si la fila llega al cruce anterior.
4. Variar la demanda y volver a ejecutar **ambos** planes para cada nivel. Mostrar en qué rango funciona la regla y dónde se revierte el resultado.
5. Si alcanza el tiempo, cargar El Cortijo como segundo escenario ilustrativo, con sus propios datos o supuestos indicados. El mismo motor debe aceptar esa configuración.

**Ficha breve:** lugar, intervención, fuentes, hipótesis, métricas, alcance del beneficio, qué accesos empeoran, costo de implementación, permisos, responsables e incentivo operativo. Para un caso privado, distinguir espera en la calle, dentro del recinto y antes del despacho.

Con geometría real y demanda supuesta tenemos una **simulación reproducible de escenarios**. Con demanda, capacidad y colas observadas podemos calibrar y contrastar el modelo. El uso operativo requiere capacidad de actualizar y validar con nuevos datos. [Fuentes](../evidencia/fuentes.md) · [Track y rúbrica](../fundamentos/track.md)

## Reutilización después del evento

- **Evaluar obras:** cambiar etapas, capacidad temporal, giros y desvíos.
- **Evaluar aperturas:** cambiar acceso, flujos y coordinación de cruces receptores.
- **Coordinar carga:** sumar turnos y servicio de portón o patio, conservando el conteo de espera.
- **Priorizar buses y emergencias:** probar prioridad condicionada y medir recuperación de la red.

La explicación no técnica y los datos mínimos de cada uso están en [soluciones reutilizables](soluciones-reutilizables.md). La [decisión de alcance](../decisiones/alcance.md) distingue el MVP de estas extensiones.
