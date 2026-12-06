import type { ComparisonResult, Network, TimelinePoint } from "../../../domain/types";

export const queueTotal = (point: TimelinePoint) =>
  Object.values(point.link_queues).reduce((total, queue) => total + queue, 0);

export function pointAt(timeline: TimelinePoint[], t: number) {
  let lo = 0;
  let hi = timeline.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (timeline[mid].time_s <= t) lo = mid + 1;
    else hi = mid;
  }
  return timeline[lo - 1];
}

export function timelineEvents(comparison: ComparisonResult, network: Network) {
  const events: { id: string; t: number; title: string; detail: string }[] = [];
  const names = new Map(network.links.map(link => [link.id, link.name]));
  const runs = [[comparison.base, "Base"], [comparison.proposal, "Propuesta"]] as const;

  for (const [run, label] of runs) {
    const capacities = new Map(run.link_metrics.map(link => [link.link_id, link.storage_capacity_veh]));
    const congested = (point: TimelinePoint) => network.links.filter(link => {
      const capacity = capacities.get(link.id) ?? link.storage_capacity_veh;
      return capacity > 0 && (point.link_queues[link.id] ?? 0) >= capacity / 2;
    });
    const onset = run.timeline.find(point => congested(point).length > 0);
    if (onset) events.push({
      id: `inicio-${label}`, t: onset.time_s, title: `Congestión · ${label}`,
      detail: congested(onset).map(link => `${link.name} (${onset.link_queues[link.id]}/${capacities.get(link.id) ?? link.storage_capacity_veh} vehículos)`).join(", "),
    });
    const spill = run.timeline.find(point => point.spillback_links.length > 0);
    if (spill) events.push({
      id: `derrame-${label}`, t: spill.time_s, title: `Primer derrame · ${label}`,
      detail: spill.spillback_links.map(id => names.get(id) ?? id).join(", "),
    });
  }

  let peak: { t: number; base: number; proposal: number } | undefined;
  for (const point of comparison.base.timeline) {
    const proposed = pointAt(comparison.proposal.timeline, point.time_s);
    if (proposed?.time_s !== point.time_s) continue;
    const base = queueTotal(point);
    const proposal = queueTotal(proposed);
    if (!peak || Math.abs(base - proposal) > Math.abs(peak.base - peak.proposal) ||
      (Math.abs(base - proposal) === Math.abs(peak.base - peak.proposal) && base + proposal > peak.base + peak.proposal)) {
      peak = { t: point.time_s, base, proposal };
    }
  }
  if (peak) events.push({
    id: "pico", t: peak.t, title: peak.base === peak.proposal ? "Pico de cola en red" : "Mayor brecha de cola en red",
    detail: `Base ${peak.base} veh · Propuesta ${peak.proposal} veh`,
  });

  const last = comparison.base.timeline.at(-1);
  if (last) events.push({
    id: "cierre", t: last.time_s, title: "Cierre",
    detail: runs.map(([run, label]) => `${label} · ${run.completed_trips} completados y ${run.pending_in_network + run.pending_external} pendientes de ${run.requested_trips} solicitados`).join(". "),
  });
  return events.sort((a, b) => a.t - b.t);
}
