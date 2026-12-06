import type { CaseDetail } from "../domain/types";

type Plan = { id: string; intersection_id?: string; phases?: { id: string; name?: string }[] };
const MODE: Record<string, string> = { auto: "autos", bus: "buses", camion: "camiones", moto: "motos", bicicleta: "bicicletas" };
const modeWord = (m: string) => MODE[m] ?? (m.startsWith("bus") ? "buses" : m);

/** Traduce la ruta técnica de un supuesto a una frase simple usando los nombres del caso. */
export function describeParam(parametro: string, d: CaseDetail | null): string {
  const links = new Map(d?.network.links.map((l) => [l.id, l.name]));
  const inters = new Map(d?.network.intersections.map((i) => [i.id, i.name]));
  const plans = (d?.base_plans ?? []) as Plan[];
  const linkName = (id: string) => links.get(id) ?? id;
  let m = /^signal_plans\.([^.]+)\.(?:phases\.([^.]+)\.)?(green_s|yellow_s|all_red_s|lost_time_s|offset_s)$/.exec(parametro);
  if (m) {
    const plan = plans.find((p) => p.id === m![1]);
    const where = plan?.intersection_id ? ` en ${inters.get(plan.intersection_id) ?? plan.intersection_id}` : "";
    const ph = plan?.phases?.find((x) => x.id === m![2]);
    const phase = m[2] ? ` de la fase «${ph?.name ?? m[2]}»` : "";
    const what = { green_s: "Verde", yellow_s: "Amarillo", all_red_s: "Todo rojo", lost_time_s: "Tiempo perdido al partir", offset_s: "Desfase del semáforo" }[m[3] as "green_s"];
    return `${what}${phase}${where}`;
  }
  m = /^demand\.[^.]+\.flows\[(.+)\]$/.exec(parametro);
  if (m) { const [origin, mode] = m[1].split(":"); return `${mode ? `${modeWord(mode)[0].toUpperCase()}${modeWord(mode).slice(1)}` : "Autos"} por hora que entran por ${linkName(origin)}`; }
  m = /^demand\.[^.]+\.stagger_min\[(.+)\]$/.exec(parametro);
  if (m) return `Minutos en que se reparten las salidas por ${linkName(m[1])} (0 = sin cambio)`;
  m = /^occupancy\.(.+)$/.exec(parametro);
  if (m) return `Personas por ${m[1] === "auto" ? "auto" : m[1].startsWith("bus") ? "bus" : m[1]}`;
  m = /^pce\.(.+)$/.exec(parametro);
  if (m) return `Peso de un ${m[1] === "auto" ? "auto" : m[1].startsWith("bus") ? "bus" : m[1]} en cola y descarga (1 = un auto)`;
  m = /^links\.([^.]+)\.saturation_flow_vph$/.exec(parametro);
  if (m) return `Autos por hora que pasan con verde en ${linkName(m[1])}`;
  m = /^links\.([^.]+)\.window_(loss_pct|start_s|end_s)$/.exec(parametro);
  if (m) return `${{ loss_pct: "Pérdida de capacidad", start_s: "Inicio de la ventana de pérdida", end_s: "Fin de la ventana de pérdida" }[m[2] as "loss_pct"]} en ${linkName(m[1])}`;
  m = /^links\.([^.]+)\.free_flow_speed_kmh$/.exec(parametro);
  if (m) return `Velocidad libre en ${linkName(m[1])}`;
  return parametro;
}

/** Cita canónica o dict → enlace y texto simple. */
export function citeLabel(c: unknown): { text: string; href?: string } {
  if (typeof c === "string") {
    if (c.startsWith("url:")) return { text: c.slice(4).replace(/^https?:\/\//, "").slice(0, 40), href: c.slice(4) };
    if (c.startsWith("doc:")) { const [id, p] = c.slice(4).split("#p"); return { text: `Documento ${id.slice(0, 6)}, p. ${p}` }; }
    if (c.startsWith("osm:")) return { text: `OpenStreetMap ${c.slice(4)}`, href: "https://www.openstreetmap.org/" };
    return { text: c };
  }
  const o = c as Record<string, unknown>;
  if (o.url) return citeLabel(`url:${o.url}`);
  if (o.doc_id) return citeLabel(`doc:${o.doc_id}#p${o.page}`);
  if (o.osm_tag) return citeLabel(`osm:${o.osm_tag}`);
  return { text: JSON.stringify(c) };
}
