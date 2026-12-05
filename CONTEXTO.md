# Contexto del proyecto — Hack Infra Futuro

## Track y desafío

Track 02 — Digital Twins para la Movilidad Urbana. Auspiciador: Patagónica.

**Desafío:** ¿Cómo reducirías la congestión sin mover el taco a otra calle? Pruébalo con un gemelo digital.

### Entregables y criterios del track

- Elegir y modelar un cruce, corredor o acceso específico.
- Comparar el escenario actual y la intervención con exactamente la misma demanda vehicular.
- Medir demora o tiempo de viaje, largo de filas y viajes completados frente a pendientes. Observar la red afectada para detectar traslados de congestión.
- Presentar una demo reproducible y una ficha breve.
- Analizar viabilidad en terreno, incluyendo costos, permisos e incentivos de la concesión.
- Caso sugerido, opcional: El Cortijo. Evaluar si el acceso desde Vespucio Norte alivia el nudo vial o traslada la fila.

## Rúbrica

| Criterio | Ponderación | Pregunta |
| --- | ---: | --- |
| Impacto | 35 % | ¿Cuánto mejoraría la vida de las personas si el proyecto prospera? |
| Creatividad | 25 % | ¿La solución es novedosa, significativamente mejor o una copia de herramientas existentes? |
| Funcionalidad | 25 % | ¿El flujo principal funciona de principio a fin? |
| Complejidad técnica | 15 % | ¿Representa la implementación de un sistema real? |

## Equipo y tiempo

Tiempo total: 20 horas, con unas 12 a 14 horas efectivas de desarrollo e integración. Equipo de tres personas:

1. Ingeniero informático: arquitectura, desarrollo core, simulación y modelado 3D en Blender.
2. Perfil informático y comercial: frontend, integración, datos, análisis económico y narrativa de negocio.
3. Ingeniero industrial con nociones de diseño: procesos, reglas operativas, métricas, UI y ficha técnica.

## Ideas de casos

### Logística urbana y carga

- **Bahías dinámicas:** habilitar pistas de carga en ventanas de 20 minutos con señalética dinámica y optimizar horarios de entrega mediante Simplex, evaluando el flujo particular.
- **Ruteo nocturno de residuos y vehículos pesados:** reasignar rutas y ventanas con optimización combinatoria y medir las demoras acumuladas en la comuna.
- **Microhubs de última milla:** transferir paquetes desde furgones a bicicletas de carga en el borde de un polígono y medir congestión y posibles colas perimetrales.

### Transporte público y peatones

- **Regularización de buses:** probar retenciones de 30 segundos en paraderos clave para reducir el efecto acordeón y la espera de pasajeros.
- **Prioridad semafórica condicional:** extender el verde para buses con alta ocupación cuando la cola transversal esté bajo un umbral, evaluando personas transportadas.
- **Oleadas peatonales:** comparar cruces exclusivos tipo scramble y canalización en salidas de metro o universidades, considerando el efecto en virajes.

### Estacionamiento, tarifas y demanda

- **Búsqueda de estacionamiento:** simular tarifas por cuadra y redirección hacia estacionamientos subterráneos. La cifra propuesta de cerca del 30 % de congestión requiere verificación local.
- **Horarios escalonados:** desfasar ingresos a colegios u oficinas en bloques de 15 minutos y medir el efecto en la punta matinal.
- **Peaje urbano dinámico:** evaluar precios y desvíos hacia vías alternativas, incluyendo calles residenciales.

### Infraestructura adaptativa y eventos críticos

- **Pistas reversibles por flujo:** activar la reversibilidad según demanda y evaluar el tiempo necesario para vaciar la pista.
- **Corredores verdes de emergencia:** anticipar el despeje de colas para ambulancias y bomberos, midiendo tiempo de respuesta y recuperación de la red.
- **Obras y desvíos:** comparar programación semafórica temporal y restricciones de viraje durante cierres de pista.

### Concesiones, autopistas y nuevas tecnologías

- **Peaje dinámico en autopistas:** probar ajustes de tarifa para moderar entradas y ondas de congestión, considerando rutas alternativas.
- **Bahías de transferencia:** comparar detenciones breves y bahías interiores para transporte por aplicaciones cerca de estaciones y terminales.
- **Flota mixta y vehículos conectados:** simular distintos porcentajes de vehículos con control de crucero adaptativo o recomendaciones de velocidad y evaluar su efecto en el corredor.

Las ideas son alternativas para evaluar; todavía no se ha seleccionado un caso. Las cifras, supuestos y resultados de cada propuesta deben validarse para el lugar elegido.
