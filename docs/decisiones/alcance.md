# Decisión de alcance

**Alcance cerrado para la hackathon:** **Costanera Center, Providencia (RM)**. Reemplaza a Chacabuco como caso principal para unir en un solo expediente el gemelo vial exigido por el [Track 02](../fundamentos/track.md), la evidencia histórica de mitigaciones y recepción por etapas ([costanera-center.md](../evidencia/costanera-center.md)), la consulta en vivo a fuentes chilenas vía **Croma** y la tesis comercial B2B/B2B2G de riesgo regulatorio y costo del atraso ([mentor-2-riesgo-regulatorio.md](../evidencia/mentor-2-riesgo-regulatorio.md)).

## Escenarios dentro del expediente Costanera

1. **Escenario 1 (principal):** **Andrés Bello con Nueva Tajamar** y cruce receptor vecino (incluidos accesos transversales). Comparar plan base explícito contra una coordinación semafórica/peatonal o restricción de viraje con la misma demanda vehicular (y peatonal si se modela). Incorporar frecuencias programadas de recorridos de **Red Movilidad** del sector obtenidos vía Croma.
2. **Escenario 2 (secundario, mismo motor, segundo JSON):** **Holanda frente al Hospital Metropolitano**. Comparar dos configuraciones temporales de obra para proteger el acceso asistencial y medir si la fila se desplaza a calles vecinas, junto al antecedente sanitario REM-20 documentado (sin atribuir causalidad clínica a un resultado vial).

## Tres capas integradas del producto

1. **Gemelo vial determinista (Core Track 02):** red con capacidad y almacenamiento finitos, bloqueo aguas arriba (spillback), espera exterior, comparación Base vs Propuesta con exactamente los mismos viajes, horarios, destinos y horizonte, y sensibilidad en cargas baja, media y alta cuando falten aforos locales. Si una propuesta empeora la operación o traslada la cola, se conserva esa conclusión y se descarta la intervención.
2. **Evidencia trazable y acelerador de propuestas (Croma + Mistral):**
   - **Croma:** consulta en vivo endpoints chilenos cubiertos (Red Movilidad, LeyChile como Ley 20.958, CMF, SII/web) con caché *write-through* oficial y trazabilidad (`observado / publicado / estimado / supuesto`, fecha, unidad, fuente).
   - **Mistral:** acelera el modelamiento de propuestas nuevas (desde texto o PDF con página de origen) generando un borrador estructurado validado estrictamente contra la red real antes de simular. El LLM nunca calcula métricas viales ni financieras.
3. **Capa B2B de riesgo regulatorio y costo del atraso (Mentor 2):** historial de permisos, vigencias y condiciones pendientes cruzado con una calculadora determinista de **delta VPN en rangos** (calendario base vs atraso, rediseño o cancelación), con supuestos editables y precedentes documentados (Costanera, Vivo Santiago II, Alto Las Condes 2, Cerrillos).

## Stack técnico y arquitectura (Clean Architecture)

- **Backend:** Python 3.14 (`uv`), FastAPI, Pydantic v2, `httpx`, `mistralai`, `pytest`. Motor mesoscópico discreto propio (sin dependencia de SUMO).
- **Frontend:** React + Vite + TypeScript + Tailwind + **MapLibre GL** (con fallback offline) + Recharts.
- **Persistencia:** archivos JSON versionados en `cases/` (sin base de datos externa) para reproducibilidad desde checkout limpio.
- **Regla de dependencia (Clean Architecture):** `domain` (puro, sin frameworks) ← `application` (casos de uso + puertos) ← `infrastructure` (motor vial, VPN, repos JSON, adaptadores Croma/Mistral) y `interfaces` (FastAPI / UI).

## Roadmap de la hackathon (12–14 h efectivas)

Prioridad estricta: **cerrar 100% el flujo técnico E2E primero; pulido visual al final.**

| Fase | Ventana | Objetivo | Criterio de salida |
|---|---|---|---|
| **F1 · Contratos y arquitectura** | H 0.0–1.5 | Clean Architecture, schemas JSON, `.env`, tests de frontera y caso inicial. | Contratos congelados y tests de arquitectura en verde. |
| **F2 · Core determinista** | H 1.5–5.0 | Motor vial (colas/spillback/sensibilidad), calculadora VPN y JSONs de Costanera. | CLI + `pytest` verifican invariantes y producen KPIs reales. |
| **F3 · Flujo E2E + Croma/Mistral** | H 5.0–8.5 | API FastAPI, adaptadores Croma (con caché) y Mistral (borrador validado) + UI funcional básica. | Flujo técnico 100% cerrado sin mocks, reproducible en checkout limpio. |
| **F4 · Pulido visual y UX** | H 8.5–11.5 | MapLibre GL Base vs Propuesta, alertas de derrame, dashboard ejecutivo B2B y presets 1-clic. | Demo legible en 15 s sin alterar cálculos del core. |
| **F5 · Freeze, ficha y ensayo** | H 11.5–13.5 | Congelar código, ficha de terreno completa y ensayo del equipo. | Demo reproducida por un tercero desde checkout limpio. |

## Contingencia de datos

Faltan aforos UOCT por giro, programación semafórica vigente y plan de etapas detallado de Holanda ([fuentes.md](../evidencia/fuentes.md)). Mientras no existan mediciones oficiales, la demanda local y el plan base de referencia se rotulan explícitamente como **supuestos**, y toda conclusión se informa por rangos de sensibilidad (cargas baja, media y alta) indicando dónde cambia el resultado.

## Casos y funciones fuera del MVP

- **Escenario extra ya implementado (reutilización del motor, no caso principal):** El Cortijo (Conchalí, Patagónica — `cases/el_cortijo_patagonica.json`).
- **Casos investigados en carpeta (presets futuros con el mismo motor por JSON):** Chacabuco (Gran Concepción), ASAT (San Antonio), Ñuñoa (`MOV-Dcs-04`), Puente Industrial, Ruta 78/68, Alerce, Avenida España.
- **Fuera de alcance de hackathon:** simulación calibrada de cualquier calle de Chile, telemetría en vivo de tránsito, predicción de desvíos de Waze, editor 3D, certificación o emisión formal de IMIV/RCA, y atribución contable de pérdidas históricas no publicadas.

Los antecedentes de evaluación previa de los 20 casos se mantienen en [MATRIZ.md](../../MATRIZ.md) y [finalistas.md](../evidencia/finalistas.md).

**Enfoque del pitch:** amplitud (50 → 20 → motor reutilizable); Costanera Center como caso principal; Patagónica / El Cortijo solo como extra.
