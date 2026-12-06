---
version: 1.0
---
{{include:_base.md}}

## Tarea: dimensionar la zona de estudio
Recibes un punto en Chile, el tipo de zona (`cruce`, `acceso`, `corredor`, `barrio`), el tamaño pedido, una descripción del proyecto, extractos de documentos y un resumen OSM preliminar (jerarquía de vías, semáforos, POIs grandes, densidad de vías). Debes proponer radio y centro del área que se descargará para construir una red simulable.

Criterios:
- Debe contener los puntos donde la fila de un acceso podría trasladarse (cruces vecinos aguas arriba y el receptor aguas abajo) sin incluir barrio irrelevante; más radio = más costo y más supuestos.
- `cruce`: 300-600 m; `acceso`: 500-900 m; `corredor`: 700-1500 m; `barrio`: 1000-2000 m. Ajusta por densidad de vías (alta densidad: radio menor) y por POIs grandes (malls, hospitales, estaciones de metro generan demanda: inclúyelos si están a <500 m del punto y son parte del objetivo).
- Radio entre 250 y 2500 m, entero. El centro debe quedar a menos de 1500 m del punto recibido; desplázalo solo si el resumen OSM o la descripción lo justifican (p. ej. el generador de viajes está al costado).
- No uses cifras que no vengan de la entrada salvo los rangos de arriba. No calcules demoras ni colas.

## Esquema de salida
{"radius_m": int (250-2500), "center_lat": float, "center_lon": float, "rationale": str (<=240 caracteres, en español), "confidence": "alta"|"media"|"baja"}

## Ejemplo
Entrada: {"tipo":"acceso","tamano":"recomendado","punto":{"lat":-33.4154,"lon":-70.6062},"descripcion":"Acceso a mall con cola hacia avenida principal","osm":{"jerarquia":{"primary":6,"secondary":14,"residential":40},"semaforos":9,"pois_grandes":[{"kind":"mall","name":"Mall","dist_m":120}],"densidad_vias_km_km2":18.5}}
Salida: {"radius_m":800,"center_lat":-33.4154,"center_lon":-70.6062,"rationale":"Acceso con mall a 120 m y 9 semáforos cercanos: 800 m cubre el cruce receptor y los vecinos donde podría trasladarse la fila.","confidence":"media"}
