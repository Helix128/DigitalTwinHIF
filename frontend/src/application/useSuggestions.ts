import { useEffect, useMemo, useState } from "react";
import { useApi } from "./ApiContext";
import type { CaseDetail, ComparisonResult } from "../domain/types";

export interface SuggestionState { items: string[]; label: string; loading: boolean }

const short = (n: string) => n.split("(")[0].trim();

/** Sustituye ids internos (lk_…, int_…) por el nombre de la calle o cruce, para que el texto sea legible. */
export function humanize(text: string, d: CaseDetail): string {
  const names = new Map<string, string>([...d.network.links.map((l) => [l.id, short(l.name)] as const), ...d.network.intersections.map((i) => [i.id, short(i.name)] as const)]);
  return [...names.keys()].sort((a, b) => b.length - a.length).reduce((t, id) => t.split(id).join(names.get(id)!), text);
}

/** Respaldo local: se arma solo con nombres reales de calles e intersecciones del caso (y alertas de la última corrida). */
export function localSuggestions(d: CaseDetail, run: ComparisonResult | null): string[] {
  const links = d.network.links.filter((l) => !l.is_external_entry || l.lanes > 0);
  const main = links.filter((l) => !l.is_transversal).map((l) => short(l.name));
  const cross = links.filter((l) => l.is_transversal).map((l) => short(l.name));
  const nodes = d.network.intersections.map((i) => short(i.name));
  const uniq = (xs: string[]) => [...new Set(xs)];
  const [a, b] = uniq(main), c = uniq(cross)[0], n = uniq(nodes)[0];
  const out: string[] = [];
  const alert = run?.spillover_alerts[0];
  if (alert) out.push(`Aliviar la fila que se devuelve en ${short(alert.link_name)}`);
  if (a) out.push(`Dar más verde a ${a} en hora punta`);
  if (a && c) out.push(`Reducir el verde de ${a} para despejar ${c}`);
  if (b) out.push(`Agregar una pista en ${b}`);
  else if (n) out.push(`Ajustar el desfase de los semáforos en ${n}`);
  return out.slice(0, 4);
}

/** Sugerencias de «¿Qué quieres probar?» del proyecto activo (Inkling vía API; respaldo local desde el mapa). */
export function useSuggestions(detail: CaseDetail | null, projectId: string | null, userProject: boolean, run: ComparisonResult | null): SuggestionState {
  const api = useApi();
  const [state, setState] = useState<SuggestionState>({ items: [], label: "", loading: false });
  const local = useMemo(() => (detail ? localSuggestions(detail, run) : []), [detail, run]);
  useEffect(() => {
    if (!detail) { setState({ items: [], label: "", loading: false }); return; }
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    const last_run = run ? {
      alerts: run.spillover_alerts.map((a) => ({ link_id: a.link_id, link_name: a.link_name, delta_queue: a.delta_queue })),
      metrics: { delta_delay_pct: run.delta_delay_pct, delta_delay_veh_min: run.delta_delay_veh_min, delta_completed_trips: run.delta_completed_trips },
    } : undefined;
    api.suggestions({ case_id: detail.id, ...(userProject && projectId ? { project_id: projectId } : {}), last_run }).then((r) => {
      if (!live) return;
      const items = r.suggestions.filter((x) => x.kind !== "pregunta").map((x) => humanize(x.text, detail)).slice(0, 4);
      if (!items.length) throw new Error("vacío");
      setState({ items, loading: false, label: r.source === "inkling" ? "Sugerencias de Inkling 2 Mini" : r.source === "mistral" ? "Sugerencias de Mistral" : "Sugerencias desde el mapa" });
    }).catch(() => { if (live) setState({ items: local, loading: false, label: "Sugerencias desde el mapa" }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.id, projectId, userProject, run]);
  return state;
}
