# Consulta territorial y simulación de intervenciones

La decisión del usuario es si conviene avanzar con un diseño, modificarlo o encargar una medición antes de invertir o ejecutar. La entrada propuesta es un documento del proyecto, una ubicación confirmada y una pregunta. La salida vincula evidencia, brechas y, cuando los insumos lo permiten, la comparación de intervenciones sobre un mapa. Ver el [relato del mentor](../evidencia/conversacion-mentor.md), el [modelo comercial acordado](../proyecto/acta-requisitos.md) y el [caso Costanera](../evidencia/costanera-center.md).

## Flujo propuesto

1. Mistral extrae del PDF las ubicaciones, restricciones, etapas y cierres con página de origen. El usuario confirma las ubicaciones o cifras ambiguas. La API permite OCR, salidas estructuradas y llamadas a funciones. [OCR](https://docs.mistral.ai/studio/document-processing/basic-ocr) · [Llamadas a funciones](https://docs.mistral.ai/inference/conversations/function-calling)
2. El backend recibe consultas permitidas del agente, llama a Croma por API o MCP para datos y antecedentes cubiertos y consulta fuentes directas cuando corresponda. Devuelve valor, unidad, periodo, geografía, fuente y clasificación como observado, publicado, estimado o supuesto. La API/MCP se ofrece públicamente. Quedan por probar las credenciales y los endpoints con la cuenta del equipo. [Croma](https://usecroma.com/en/about)
3. El agente propone una intervención en un formato validable. El backend comprueba que la calle, pista o fase exista y que haya insumos para evaluar el cambio. Un motor determinista calcula dos escenarios con la misma demanda, horarios, destinos y horizonte. Con rangos defendibles, informa sensibilidad y cuándo cambia la conclusión. Con datos insuficientes, identifica qué medir.
4. La escena 2D muestra geometría, tramos afectados, demora total, cola por acceso y viajes completados o pendientes. Cada corrida conserva los parámetros y la procedencia de los insumos para repetir la comparación.

Las claves de Mistral y Croma se configuran por separado en el backend. Antes de subir documentos de un cliente al proveedor de OCR, acordar qué archivos se pueden transferir. El prototipo puede partir de un expediente público.

## Alcance nacional y primer incremento

| Alcance | Complejidad | Dependencia |
|---|---|---|
| Consultar evidencia pública nacional por ubicación | Media | Cobertura y resolución de cada fuente. |
| Simular un cruce real preparado | Media-alta | Geometría, demanda por giro, fases y calibración local. |
| Simular cualquier cruce del país con resultados calibrados | Muy alta | Levantar, actualizar y validar aforos, fases y capacidad caso a caso. |

El primer incremento propuesto prueba una cadena completa con un PDF, un punto del mapa, una consulta Croma en vivo, una fuente oficial y una intervención sobre un cruce preparado. La primera meta sugerida para un sprint de una hora es verificar que Mistral solicite un dato, que el backend lo obtenga de Croma y que la app muestre el valor con unidad, fecha y fuente. La meta de cada sprint posterior se acuerda al cierre del anterior.

En prevención, la evaluación puede comparar cierres, accesos alternativos o etapas de obra antes de ejecutarlas. Para modelar evacuaciones por desastre se requieren datos adicionales sobre ocupación, rutas, zonas seguras y validación mediante simulacros o registros. En el caso hospitalario, un modelo de tránsito permite evaluar acceso. Una estimación de capacidad clínica requiere datos sanitarios y criterios del hospital.

La [decisión de alcance](../decisiones/alcance.md) define el MVP vigente.

## Alternativas discutidas por el equipo

Rodolfo propuso seis familias de problemas. Se registran como hipótesis de producto del equipo. Las referencias de los casos y sus puntajes están en la [matriz maestra](../../MATRIZ.md) y en la [investigación nacional](../evidencia/casos-chile.md).

| Familia | Decisión que busca apoyar |
|---|---|
| Mitigación de obras y contingencias viales | Elegir desvíos, cierres, restricciones de giro y ajustes semafóricos para que una obra o contingencia no sature calles vecinas. |
| Interfaz autopista–ciudad | Coordinar ramales, caletera y cruces semaforizados para evitar el desborde de colas entre redes. |
| Capacidad vial y semafórica | Evaluar fases, coordinación, reversibilidad y restricciones de giro antes de intervenir un corredor. |
| Movilidad masiva y prioridad de personas | Probar regulación de buses, asignación de paraderos y prioridad semafórica con métricas por pasajero. |
| Logística urbana y borde de calzada | Organizar carga, descarga, estacionamiento y ascenso de pasajeros frente a polos atractores. |
| Evaluación de impactos y mitigaciones | Comparar alternativas para proyectos inmobiliarios o públicos y estimar efectos viales, costos y resultados socioambientales si hay datos suficientes. |

Obras y autopista–ciudad pueden compartir grafo vial, asignación de demanda y comparación de escenarios. Los casos que requieran colas dinámicas, interacción entre buses y peatones, operación en tiempo real o evaluación socioambiental necesitan insumos y validación propios. Permisos, emisión de fichas oficiales y ahorros atribuidos a las intervenciones dependen de la evidencia y revisión de las entidades correspondientes.
