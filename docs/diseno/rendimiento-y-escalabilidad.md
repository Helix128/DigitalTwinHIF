# Rendimiento y escalabilidad del motor

## Medición observada

Medición local del `DiscreteQueueTrafficSimulator`; son latencias del cómputo del motor, no del endpoint HTTP. Cada fila tuvo una corrida de calentamiento y cinco mediciones con `time.perf_counter_ns()`. `p50` es la mediana; `p95` usa nearest-rank, por lo que con cinco muestras coincide con el máximo. Tiempos en milisegundos. En casos reales se midieron los tres perfiles de demanda con `dt_s=1` y `5`; los escenarios sintéticos usan cadenas de cruces y `dt_s=5`.

- Estado: **observado** en esta ejecución; fecha UTC: `2026-12-06 01:29:33` (2026-12-05, hora de Santiago).
- Entorno: Python `3.12.15`; Linux `7.3.3-1-cachyos-x86_64`; AMD Ryzen 7 7735HS with Radeon Graphics.
- Reproducción: `cd backend && uv run python ../scripts/benchmark_engine.py --repetitions 5 --json`.
- La demanda sintética y las topologías sintéticas son **supuestos de benchmark**, generados determinísticamente por el script; los casos del repo se cargan desde sus JSON. No son aforos observados.

| Caso / demanda | Tramos | Viajes | dt (s) | p50 (ms) | p95 (ms) | Máx. (ms) |
|---|---:|---:|---:|---:|---:|---:|
| Costanera Holanda · baja | 4 | 911 | 1 | 15.520 | 15.855 | 15.855 |
| Costanera Holanda · baja | 4 | 911 | 5 | 6.656 | 6.708 | 6.708 |
| Costanera Holanda · media | 4 | 1.215 | 1 | 17.205 | 17.294 | 17.294 |
| Costanera Holanda · media | 4 | 1.215 | 5 | 7.997 | 8.264 | 8.264 |
| Costanera Holanda · alta | 4 | 1.519 | 1 | 18.559 | 19.088 | 19.088 |
| Costanera Holanda · alta | 4 | 1.519 | 5 | 9.287 | 9.600 | 9.600 |
| Costanera Tajamar · baja | 6 | 1.260 | 1 | 23.625 | 28.800 | 28.800 |
| Costanera Tajamar · baja | 6 | 1.260 | 5 | 9.684 | 10.413 | 10.413 |
| Costanera Tajamar · media | 6 | 1.680 | 1 | 24.747 | 26.391 | 26.391 |
| Costanera Tajamar · media | 6 | 1.680 | 5 | 11.470 | 11.751 | 11.751 |
| Costanera Tajamar · alta | 6 | 2.184 | 1 | 26.082 | 26.289 | 26.289 |
| Costanera Tajamar · alta | 6 | 2.184 | 5 | 12.191 | 12.523 | 12.523 |
| El Cortijo · baja | 6 | 896 | 1 | 23.069 | 24.062 | 24.062 |
| El Cortijo · baja | 6 | 896 | 5 | 7.983 | 8.461 | 8.461 |
| El Cortijo · media | 6 | 1.195 | 1 | 22.152 | 22.738 | 22.738 |
| El Cortijo · media | 6 | 1.195 | 5 | 9.205 | 9.498 | 9.498 |
| El Cortijo · alta | 6 | 1.553 | 1 | 26.371 | 27.198 | 27.198 |
| El Cortijo · alta | 6 | 1.553 | 5 | 7.791 | 8.618 | 8.618 |

| Red sintética (cruces) | Tramos | Viajes | dt (s) | p50 (ms) | p95 (ms) | Máx. (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 11 | 100 | 5 | 2.168 | 2.278 | 2.278 |
| 10 | 11 | 1.000 | 5 | 5.743 | 6.090 | 6.090 |
| 10 | 11 | 10.000 | 5 | 24.394 | 28.919 | 28.919 |
| 25 | 26 | 100 | 5 | 3.835 | 3.865 | 3.865 |
| 25 | 26 | 1.000 | 5 | 11.185 | 11.340 | 11.340 |
| 25 | 26 | 10.000 | 5 | 36.010 | 39.842 | 39.842 |
| 50 | 51 | 100 | 5 | 5.905 | 5.940 | 5.940 |
| 50 | 51 | 1.000 | 5 | 16.623 | 16.946 | 16.946 |
| 50 | 51 | 10.000 | 5 | 49.184 | 53.645 | 53.645 |

En esta muestra, bajar `dt_s` de 5 a 1 elevó la latencia en todos los perfiles reales (aprox. 2,1–3,0×). En sintéticos de 50 cruces y 10.000 viajes, p50 fue 49,184 ms y máximo 53,645 ms. La tendencia refleja el recorrido por pasos temporales y tramos más el trabajo por viaje; no extrapola a topologías ni patrones de demanda distintos.

## Cuellos de botella y límites

El benchmark invoca el simulador directamente y no hace llamadas a Mistral/Inkling ni Croma: esas dependencias de red pueden añadir latencia variable en solicitudes de propuestas o evidencia, pero no intervienen en estas mediciones. El costo local visible escala con los pasos `ceil(horizon_s / dt_s)`, el número de tramos y los viajes que se encolan/transitan. El motor recorre los tramos por paso, conserva colas por vehículo y agrega métricas/timeline; para este benchmark el timeline se desactiva para medir el camino sin retención de snapshots.

El benchmark es de un proceso, sin carga concurrente ni muestreo prolongado. Cinco repeticiones dan una primera referencia, no un SLA ni una comparación estadística robusta; el p95 nearest-rank en esta muestra de tamaño cinco es el máximo. Los resultados dependen de CPU, frecuencia, carga del sistema, Python y parámetros de horizonte. Los perfiles tienen horizontes propios del caso; por eso la comparación entre casos no controla todas las variables.

## Ruta de escalamiento compatible con Clean Architecture

1. Mantener este simulador como implementación de referencia y baseline determinista.
2. Si mediciones representativas muestran que el recorrido por pasos domina, perfilar primero y optimizar únicamente esa sección. NumPy puede servir para operaciones numéricas por lotes; PyO3 podría acelerar el bucle crítico si el perfil lo justifica.
3. Encapsular cualquier backend optimizado tras el puerto de simulación definido en `application/`. Sus adaptadores concretos van en `infrastructure/simulation/`; `domain/` y `application/` no deben importar NumPy, PyO3 ni bibliotecas de red.
4. Comparar cada implementación con las mismas demandas y exigir igualdad de conservación de viajes, métricas y determinismo antes de adoptarla. Repetir el benchmark con las mismas opciones y declarar el entorno.

La elección de `perf_counter_ns()` mide intervalos de ejecución con reloj de alta resolución; la documentación oficial de Python describe `perf_counter` para medir duraciones cortas y su variante de nanosegundos [Python 3.12, `time`](https://docs.python.org/3.12/library/time.html). Se contrastó ese criterio mediante búsqueda en Croma, que localizó la misma documentación oficial [resultado Croma: Python `time`](https://docs.python.org/3/library/time.html); también se verificó directamente en la web. Estas fuentes describen el reloj utilizado, no validan las cifras de este benchmark, que son mediciones locales reproducibles mediante el comando indicado.
