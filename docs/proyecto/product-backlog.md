# Product backlog · Costanera Center (Hackathon F1–F5)

Backlog ejecutable en paralelo por equipo + agentes IA para cumplir el [acta de requisitos](acta-requisitos.md) y el [alcance vigente](../decisiones/alcance.md). Regla operativa: **100% flujo técnico E2E cerrado antes de F4 (pulido visual)**.

| Fase | ID | Ítem | Req | Depende de | Aceptación verificable | Estado |
|---|---|---|---|---|---|---|
| **F1** | PB-01 | Estructura Clean Architecture, `.env.example` y test de fronteras | R9 | — | Capas `domain/application/infrastructure/interfaces` creadas; `pytest` valida que `domain` y `application` no importan frameworks externos. | Listo |
| **F1** | PB-02 | Contratos JSON y caso base Costanera (Nueva Tajamar) | R1 | PB-01 | Schema JSON versionado y archivo `cases/costanera_nueva_tajamar.json` con coordenadas reales, fuentes oficiales y brechas rotuladas. | Listo |
| **F2** | PB-03 | Motor vial determinista (colas finitas, spillback, sensibilidad) | R2, R3, R4, R5 | PB-01, PB-02 | Corridas Base vs Propuesta + 3 cargas en <150 ms; `pytest` prueba conservación de viajes, bloqueo aguas arriba y detección de traslado. | Listo |
| **F2** | PB-04 | Motor financiero B2B (VPN atraso/rediseño en rangos) | R8 | PB-01 | Función determinista compara calendario base vs atraso/rediseño/cancelación; tests validan sensibilidad y prohibición de doble conteo. | Listo |
| **F2** | PB-05 | Escenario 2 Costanera: Holanda–Hospital Metropolitano | R1, R3 | PB-02, PB-03 | Archivo `cases/costanera_holanda_hospital.json` corre sobre el mismo motor sin cambiar código; incluye datos REM-20 rotulados. | Listo |
| **F3** | PB-06 | Adaptador Croma en vivo + caché oficial *write-through* | R6 | PB-01 | Consulta real a Red Movilidad (recorridos del entorno) y LeyChile/CMF con normalización `EvidenceRecord` y fallback offline probado. | Listo |
| **F3** | PB-07 | Adaptador Mistral acelerador de propuestas (texto + PDF OCR) | R7 | PB-01, PB-03 | Genera `ProposalPatch` con citas de página y brechas; validador rechaza IDs inválidos; confirmación humana dispara simulación real. | Listo |
| **F3** | PB-08 | API FastAPI + Frontend E2E funcional (wireframe vivo) | R2–R9 | PB-03..PB-07 | UI corre Base vs Propuesta, sensibilidad, Croma, borrador Mistral y VPN contra API real (cero mocks). | En curso |
| **F4** | PB-09 | Pulido visual MapLibre GL + Dashboard ejecutivo B2B | R4, R8 | PB-08 | Mapa 2D WebGL (con fallback offline) muestra colas y alertas de derrame lado a lado, panel VPN claro y presets 1-clic. | Pendiente |
| **F5** | PB-10 | Ficha de terreno, freeze y reproducción desde checkout limpio | R9 | PB-08, PB-09 | Tercero clona repo, ejecuta backend+frontend+tests en limpio y valida ficha de actores, costos, permisos e incentivos. | Pendiente |

## Cadencia para agentes y equipo

- **Regla de contrato:** ningún agente cambia campos de `domain/models.py` o `cases/schema/` sin actualizar tests y avisar al integrador.
- **Sprints de 60 minutos:** al cierre de cada hora se revisan tests en verde, commits y bloqueos antes de pasar a la siguiente fase.
