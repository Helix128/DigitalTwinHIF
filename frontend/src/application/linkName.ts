/** Nombres de tramo legibles: traduce el tipo de vía OSM de los nombres generados («Vía sin nombre (residential)»). */
const HIGHWAY: Record<string, string> = {
  motorway: "autopista", motorway_link: "enlace de autopista", trunk: "troncal", trunk_link: "enlace troncal",
  primary: "primaria", primary_link: "enlace primario", secondary: "secundaria", secondary_link: "enlace secundario",
  tertiary: "terciaria", tertiary_link: "enlace terciario", residential: "residencial", unclassified: "local",
  service: "de servicio", living_street: "de convivencia", road: "sin clasificar",
};

export function linkLabel(name: string): string {
  const m = /^Vía sin nombre \(([^)]+)\)$/.exec(name.trim());
  if (!m) return name;
  const kind = HIGHWAY[m[1].trim().toLowerCase()];
  return kind ? `Vía sin nombre (${kind})` : "Vía sin nombre";
}

/** «1 tramo» / «3 tramos». */
export const tramos = (n: number) => `${n} ${n === 1 ? "tramo" : "tramos"}`;
