/** Glosario de la demo: definiciones en español claro para las ayudas contextuales. Puro texto, sin cifras. */
import type { DataStatus } from "../domain/types";

export const GLOSSARY = {
  delay:
    "Demora total (veh·min): minutos que todos los vehículos pierden frente a circular a flujo libre, sumados en el horizonte simulado. Es una proyección del modelo (estimado, salida del modelo), no una medición.",
  personHours:
    "Horas-persona: la demora vehicular multiplicada por una ocupación por modo que asumimos (p. ej. auto o bus) y pasada a horas. Sirve para comparar impacto en personas; no es un conteo de pasajeros.",
  spillback:
    "Derrame (spillback): la cola llena un tramo y bloquea el ingreso desde el tramo anterior. Una cola puede crecer o trasladarse sin llegar a bloquearlo.",
  fingerprint:
    "Huella de demanda: identificador del conjunto de viajes simulado. Si base y propuesta comparten huella y viajes solicitados, se comparan exactamente los mismos viajes.",
  vpn:
    "Rango VPN B2B: valor presente neto del proyecto si se atrasa o rediseña, en escenarios bajo, medio y alto. Usa parámetros editables e ilustrativos; no es una pérdida auditada.",
  balance:
    "Balance de viajes: completados + pendientes en red + pendientes externos debe igualar a los solicitados. Si cuadra, ningún viaje se perdió en la simulación.",
  saturation: "Saturación transversal: cola máxima dividida por la capacidad de almacenamiento del tramo transversal. Al 85 %, la cola ocupa 85 de cada 100 espacios para vehículos.",
  saturationFlow: "Flujo de saturación: tasa máxima de paso con una cola continua durante el verde, expresada en vehículos por hora de verde.",
  offset: "Desfase: diferencia de tiempo entre el inicio de los ciclos de semáforos coordinados.",
  effectiveGreen: "Verde efectivo: tiempo del ciclo en que el movimiento puede aprovechar realmente el paso, descontando tiempos perdidos.",
  vehicleMinutes: "Vehículo-minutos: suma de los minutos de demora de todos los vehículos durante la simulación.",
  avgDelay: "Demora media por viaje: demora total dividida por los viajes solicitados. Incluye la espera acumulada de los viajes pendientes hasta el cierre.",
  pending: "Pendientes en red: ya entraron y siguen en camino al cierre. Pendientes externos: siguen esperando entrar. Ambos se suman a los completados para verificar el total solicitado.",
  occupancy: "Ocupación: cantidad de personas por vehículo asumida para convertir demora vehicular en horas-persona; no es un conteo de pasajeros.",
  storageCapacity: "Capacidad de almacenamiento: espacio disponible para vehículos en un tramo antes de que la cola alcance el tramo anterior.",
  transversal: "Calle transversal: tramo que cruza el eje principal. Revisar su cola ayuda a detectar si la congestión se trasladó.",
  loadSensitivity: "Sensibilidad a la demanda: comparación del resultado al variar la cantidad de viajes supuesta; no es una predicción de demanda.",
  delayVpn: "VPN del costo del atraso: valor actual del costo estimado de retrasar el proyecto, calculado con supuestos y expresado como rango.",
  discountRate: "Tasa de descuento: porcentaje usado para expresar dinero futuro en su valor de hoy.",
  holdingCost: "Holding cost: gastos mensuales de mantener el proyecto durante el atraso, por ejemplo arriendo, seguridad o conservación.",
  annualCashflow: "Flujo de caja anual: ingresos menos costos esperados en un año, según los supuestos del cálculo.",
  salvageValue: "Valor residual: valor que se supone conservará el activo al final del período evaluado.",
  scenarios: "Bajo, medio y alto: tres combinaciones de supuestos que muestran cuánto puede variar el resultado del modelo.",
  evidence: "Evidencia: antecedentes que respaldan una cifra o afirmación, identificados por fuente, fecha y alcance.",
  queueColor:
    "Color y grosor de cada tramo: cola dividida por su capacidad de almacenamiento (verde libre, rojo lleno). Los círculos violeta son colas fuera de la red modelada.",
} as const;

export const STATUS_HELP: Record<DataStatus, string> = {
  observado: "Observado: medido en terreno (conteo, sensor o registro).",
  publicado: "Publicado: dato oficial publicado por una fuente identificada, con fecha y URL.",
  estimado: "Estimado: calculado a partir de datos reales con un método explícito.",
  supuesto: "Supuesto: parámetro de entrada sin medición (p. ej. ocupación o demanda); sirve para comparar escenarios. Las salidas del modelo se rotulan «estimado».",
};
