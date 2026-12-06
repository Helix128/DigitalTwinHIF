/** Glosario de la demo: definiciones en español claro para las ayudas contextuales. Puro texto, sin cifras. */
import type { DataStatus } from "../domain/types";

export const GLOSSARY = {
  delay:
    "Demora total (veh·min): minutos que todos los vehículos pierden frente a circular a flujo libre, sumados en el horizonte simulado. Es una proyección del modelo (supuesto), no una medición.",
  personHours:
    "Horas-persona: la demora vehicular multiplicada por una ocupación por modo que asumimos (p. ej. auto o bus) y pasada a horas. Sirve para comparar impacto en personas; no es un conteo de pasajeros.",
  spillback:
    "Spillback (bloqueo aguas arriba): la cola de un tramo llena su espacio y alcanza el cruce anterior, bloqueándolo. Una propuesta que reduce demora pero traslada la cola a otro acceso queda en revisión.",
  fingerprint:
    "Huella de demanda: identificador del conjunto de viajes simulado. Si base y propuesta comparten huella y viajes solicitados, se comparan exactamente los mismos viajes.",
  vpn:
    "Rango VPN B2B: valor presente neto del proyecto si se atrasa o rediseña, en escenarios bajo, medio y alto. Usa parámetros editables e ilustrativos; no es una pérdida auditada.",
  balance:
    "Balance de viajes: completados + pendientes en red + pendientes externos debe igualar a los solicitados. Si cuadra, ningún viaje se perdió en la simulación.",
  queueColor:
    "Color y grosor de cada tramo: cola dividida por su capacidad de almacenamiento (verde libre, rojo lleno). Los círculos violeta son colas fuera de la red modelada.",
} as const;

export const STATUS_HELP: Record<DataStatus, string> = {
  observado: "Observado: medido en terreno (conteo, sensor o registro).",
  publicado: "Publicado: dato oficial publicado por una fuente identificada, con fecha y URL.",
  estimado: "Estimado: calculado a partir de datos reales con un método explícito.",
  supuesto: "Supuesto: parámetro o proyección del modelo; sirve para comparar escenarios, no como dato medido.",
};
