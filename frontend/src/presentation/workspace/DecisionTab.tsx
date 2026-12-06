import { useEffect, useState } from "react";
import type { DelayVpnRequest, DeveloperDecision, DeveloperDecisionRequest } from "../../domain/types";
import { DECISION_CHOICES, backendRedesignThreshold, choiceSentence, parseThreshold } from "../../application/developerDecision";
import { GLOSSARY } from "../../application/glossary";
import { StatusBadge } from "../dashboard/StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconInfo } from "../ui/icons";
import { VpnRange } from "./CostTab";

export interface DecisionTabProps {
  req: DelayVpnRequest | null;
  decision: DeveloperDecision | null;
  /** Petición con que se calculó `decision` y la vigente: si difieren, la recomendación está desactualizada. */
  usedRequest: DeveloperDecisionRequest | null;
  currentRequest: DeveloperDecisionRequest | null;
  loading: boolean;
  error: string | null;
  redesignLossPct: number | null;
  onRedesignLossPct: (n: number | null) => void;
  onCompute: () => void;
  /** Calcula solo al abrir la pestaña (por defecto sí; las pruebas estáticas no ejecutan efectos). */
  autoCompute?: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Pestaña Decisión: una pantalla con recomendación, costo del atraso, condicionantes y brechas. */
export function DecisionTab(p: DecisionTabProps) {
  const { decision: d } = p;
  const canCompute = !!p.req;
  useEffect(() => {
    if ((p.autoCompute ?? true) && canCompute && !d && !p.loading && !p.error) p.onCompute();
    // Solo al abrir o cambiar de proyecto: un error no debe reintentar en bucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCompute, !!d]);
  const [raw, setRaw] = useState<string | null>(null);
  if (!p.req) return <p className="text-body text-ink-muted">Carga un proyecto con supuestos financieros (VPN) para ver la recomendación.</p>;
  const stale = !!d && !!p.usedRequest && !same(p.usedRequest, p.currentRequest);
  const shown = raw ?? (p.redesignLossPct !== null ? String(p.redesignLossPct) : backendRedesignThreshold(d) !== null ? String(backendRedesignThreshold(d)) : "");
  const invalid = raw !== null && raw.trim() !== "" && parseThreshold(raw) === null;
  const refresh = (
    <button type="button" onClick={() => { if (!p.loading) p.onCompute(); }} aria-disabled={p.loading || undefined} aria-busy={p.loading} className="btn btn-secondary btn-sm w-full">
      {p.loading ? "Calculando…" : d ? "Actualizar recomendación" : "Ver recomendación"}
    </button>
  );
  return (
    <div className="space-y-4">
      {p.loading && !d && <p role="status" className="text-body text-ink-muted">Calculando la recomendación…</p>}
      {p.error && <p role="alert" className="flex items-start gap-1.5 text-body font-medium text-negative"><IconInfo className="mt-0.5 shrink-0" /> No pudimos calcular la recomendación: {p.error}</p>}
      {!d && !p.loading && !p.error && <p className="text-body text-ink-subtle">Todavía no hay recomendación para este proyecto.</p>}
      {d && (
        <div className={stale ? "space-y-4 opacity-60" : "space-y-4"}>
          <section aria-label="Recomendación">
            <h3 className="text-title font-semibold leading-snug text-ink">{choiceSentence(d.decision)}</h3>
            <ul className="mt-2 grid grid-cols-3 gap-1.5" aria-label="Opciones">
              {DECISION_CHOICES.map((c) => {
                const on = c.key === d.decision;
                return (
                  <li key={c.key} aria-current={on ? "true" : undefined} data-chosen={on ? "true" : "false"}
                    className={`rounded-control border px-2 py-1.5 text-body ${on ? "border-accent bg-accent/10 font-semibold text-ink" : "border-line text-ink-subtle"}`}>
                    {c.label}{on && <span className="sr-only"> (recomendada según los supuestos)</span>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-body text-ink">{d.titular}</p>
            <p className="mt-1 text-meta text-ink-subtle">Recomendación según supuestos; no es una medida aprobada.</p>
            {d.razones.length > 0 && (
              <ul className="mt-1.5 space-y-1 text-body">
                {d.razones.map((r, i) => <li key={i} className="flex items-start gap-1.5"><span className="mt-0.5"><StatusBadge status={r.estatus} /></span><span>{r.texto}</span></li>)}
              </ul>
            )}
          </section>

          <section aria-label="Costo del atraso">
            <h3 className="label mb-1 text-title font-semibold text-ink">Costo del atraso <HelpTip label="VPN del atraso" text={GLOSSARY.delayVpn} /> <StatusBadge status="supuesto" /></h3>
            <VpnRange vpn={d.vpn} stale={stale} />
          </section>

          <section aria-label="Condicionantes pendientes">
            <h3 className="label mb-1 text-title font-semibold text-ink">Qué falta y quién lo autoriza</h3>
            {d.condicionantes.length === 0 ? <p className="text-body text-ink-subtle">Sin condicionantes pendientes informados.</p> : (
              <ul className="space-y-2">
                {d.condicionantes.map((c) => (
                  <li key={c.id} className="rounded-control border border-line p-2 text-body">
                    <p className="font-semibold text-ink">{c.pendiente}</p>
                    <p className="text-ink-muted">Autoriza: {c.autoridad} · {c.resolucion} · {c.estado}</p>
                    <p className="text-meta text-ink-subtle">{c.proyecto} <StatusBadge status="publicado" /> {c.fuente_url && <a href={c.fuente_url} target="_blank" rel="noreferrer noopener" className="text-accent underline">Ver fuente oficial</a>}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Brechas">
            <h3 className="label mb-1 text-title font-semibold text-ink">Brechas de información</h3>
            {d.brechas.length === 0 ? <p className="text-body text-ink-subtle">Sin brechas informadas.</p> : (
              <ul className="space-y-1 text-body">
                {d.brechas.map((g, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    {g.cambia_decision && <span className="label shrink-0 rounded-control border border-warning px-1.5 text-micro font-semibold text-warning">Cambia la decisión</span>}
                    <span>{g.texto}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {stale && <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-body font-medium text-warning"><IconInfo className="shrink-0" /> Cambiaron los supuestos o la simulación: actualiza la recomendación.</p>}
      <label className="block text-body">
        <span className="text-ink-muted">Umbral de rediseño: pérdida del VPN (%) desde la cual conviene rediseñar <StatusBadge status="supuesto" /></span>
        <input type="number" inputMode="decimal" min={0} max={100} step={1} aria-label="Umbral de rediseño (% de pérdida)" aria-invalid={invalid || undefined}
          value={shown} placeholder="el del sistema" className="mt-1 w-full rounded-control border border-line px-2 py-1"
          onChange={(e) => { setRaw(e.target.value); p.onRedesignLossPct(parseThreshold(e.target.value)); }} />
        {invalid && <span role="alert" className="text-meta text-negative">Escribe un número entre 0 y 100.</span>}
      </label>
      {refresh}
    </div>
  );
}
