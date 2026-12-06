/**
 * Catálogo local de tipos de proyecto.
 * Contrato sincronizado con backend/src/digital_twin/application/intent.py
 * (paridad verificada por backend/tests/test_project_types_parity.py).
 */
import type { BaseTipo } from "../domain/types";
export type { BaseTipo };
export interface ProjectType { id: string; group: string; label: string; line: string; base: BaseTipo; words: string[]; featured?: boolean }

export const GROUPS = ["Comercio", "Salud", "Educación", "Vivienda", "Oficinas", "Transporte público", "Vialidad", "Eventos", "Industria y logística", "Equipamiento", "Infraestructura mayor"] as const;

const t = (id: string, group: (typeof GROUPS)[number], label: string, base: BaseTipo, line: string, words: string[], featured = false): ProjectType => ({ id, group, label, base, line, words, featured });

export const PROJECT_TYPES: ProjectType[] = [
  t("mall", "Comercio", "Mall o centro comercial", "acceso", "Entradas y salidas de estacionamiento.", ["tienda", "costanera", "shopping", "retail"], true),
  t("supermercado", "Comercio", "Supermercado", "acceso", "Fila de autos y camiones de reparto.", ["lider", "jumbo", "unimarc", "tottus"]),
  t("strip_center", "Comercio", "Strip center", "acceso", "Galería de locales con acceso a la calle.", ["galeria", "locales", "paseo comercial"]),
  t("local_estacionamiento", "Comercio", "Local con estacionamiento", "acceso", "Restaurante, farmacia o tienda con playa propia.", ["restaurante", "farmacia", "banco", "servicentro"]),
  t("hospital", "Salud", "Hospital", "acceso", "Urgencias, ambulancias y visitas.", ["urgencia", "ambulancia", "red de salud"], true),
  t("clinica", "Salud", "Clínica", "acceso", "Acceso de pacientes y estacionamiento.", ["centro medico", "salud privada"]),
  t("cesfam", "Salud", "CESFAM o consultorio", "acceso", "Atención primaria en un barrio.", ["consultorio", "posta", "sapu"]),
  t("colegio", "Educación", "Colegio", "acceso", "Entrada y salida escolar en horas punta.", ["escuela", "liceo", "colegio", "furgones escolares"], true),
  t("universidad", "Educación", "Universidad o instituto", "barrio", "Campus con varios accesos.", ["campus", "instituto", "cft", "estudiantes"]),
  t("jardin_infantil", "Educación", "Jardín infantil", "acceso", "Retiro de niños por la calle.", ["sala cuna", "parvulos", "junji"]),
  t("condominio", "Vivienda", "Condominio", "acceso", "Portería y salida a la calle.", ["parcela", "casas", "conjunto habitacional"]),
  t("edificio_altura", "Vivienda", "Edificio en altura", "acceso", "Torres de departamentos nuevas.", ["torre", "departamentos", "inmobiliaria", "densificacion"], true),
  t("loteo", "Vivienda", "Loteo o barrio nuevo", "barrio", "Un sector que se urbaniza.", ["urbanizacion", "poblacion", "villa", "subdivision"]),
  t("oficinas", "Oficinas", "Edificio de oficinas", "acceso", "Hora punta de entrada y salida.", ["corporativo", "oficina", "parque empresarial", "sanhattan"]),
  t("paradero", "Transporte público", "Paradero de buses", "acceso", "Detención de buses y pasajeros.", ["parada", "bus", "micro", "red movilidad"]),
  t("corredor_buses", "Transporte público", "Corredor de buses", "corredor", "Pistas exclusivas o prioridad al bus.", ["pista solo bus", "transantiago", "transporte publico"]),
  t("estacion_metro", "Transporte público", "Estación de Metro o tren", "barrio", "Acceso de pasajeros y buses alimentadores.", ["metro", "tren", "efe", "estacion", "intermodal"]),
  t("terminal", "Transporte público", "Terminal de buses", "acceso", "Salida y llegada de buses interurbanos.", ["interurbano", "rodoviario", "terminal"]),
  t("cruce_semaforizado", "Vialidad", "Cruce con semáforo", "cruce", "Una intersección y su reparto de verde.", ["interseccion", "semaforo", "esquina", "cruce"], true),
  t("rotonda", "Vialidad", "Rotonda", "cruce", "Entradas y salidas de una rotonda.", ["rotatoria", "redondel"]),
  t("ciclovia", "Vialidad", "Ciclovía", "corredor", "Quitar o agregar pista para bicicletas.", ["bicicleta", "ciclo", "ciclista", "pista bici"]),
  t("cambio_sentido", "Vialidad", "Cambio de sentido de calle", "corredor", "Pasar una calle a un solo sentido o a doble vía.", ["unidireccional", "doble via", "sentido unico"]),
  t("ensanche", "Vialidad", "Ensanche de calzada", "corredor", "Más pistas en un tramo.", ["pista adicional", "ampliacion", "mas pistas"]),
  t("paso_desnivel", "Vialidad", "Puente o paso bajo nivel", "cruce", "Separar flujos en un cruce.", ["puente", "paso bajo", "viaducto", "desnivel", "tunel"]),
  t("cierre_obra", "Vialidad", "Cierre temporal por obra", "corredor", "Desvío mientras una calle está cerrada.", ["obra", "desvio", "cierre", "trabajos", "faena"]),
  t("estadio_evento", "Eventos", "Estadio o concierto", "barrio", "Salida masiva en pocas horas.", ["partido", "concierto", "evento", "espectaculo", "masivo"]),
  t("feria", "Eventos", "Feria o mercado", "corredor", "Calle ocupada por puestos y compradores.", ["mercado", "vega", "feria libre", "puestos"]),
  t("bodega_logistica", "Industria y logística", "Bodega o logística", "acceso", "Ingreso de camiones a una bodega.", ["camiones", "carga", "galpon", "bodega"]),
  t("centro_distribucion", "Industria y logística", "Centro de distribución", "acceso", "Flujo grande de camiones y personal.", ["logistico", "distribucion", "despacho", "cd"]),
  t("parque", "Equipamiento", "Parque", "barrio", "Visitas en fines de semana.", ["plaza", "areas verdes", "paseo"]),
  t("recinto_deportivo", "Equipamiento", "Recinto deportivo", "acceso", "Gimnasio o cancha con estacionamiento.", ["gimnasio", "cancha", "deportivo", "piscina"]),
  t("aeropuerto", "Infraestructura mayor", "Aeropuerto", "barrio", "Terminal de pasajeros con accesos y estacionamientos.", ["aerodromo", "terminal aereo", "vuelos", "aeroportuario"]),
  t("puerto", "Infraestructura mayor", "Puerto o terminal de carga", "acceso", "Ingreso y salida de camiones de un recinto portuario.", ["portuario", "muelle", "contenedores", "naves"]),
  t("autopista", "Infraestructura mayor", "Autopista o concesión vial", "corredor", "Enlaces y tramos de una vía concesionada.", ["concesion", "peaje", "ruta", "enlace", "mop"]),
];

export const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const hay = (p: ProjectType) => norm([p.label, p.line, p.group, ...p.words].join(" "));
const HAY = new Map(PROJECT_TYPES.map((p) => [p.id, hay(p)]));

/** Filtro local instantáneo: todas las palabras del texto deben aparecer (sin tildes, con sinónimos). */
export function filterTypes(q: string): ProjectType[] {
  const toks = norm(q).split(" ").filter((x) => x.length > 1);
  if (!toks.length) return PROJECT_TYPES;
  return PROJECT_TYPES.filter((p) => toks.every((k) => HAY.get(p.id)!.includes(k)));
}
export const typeById = (id: string | null | undefined) => PROJECT_TYPES.find((p) => p.id === id) ?? null;
