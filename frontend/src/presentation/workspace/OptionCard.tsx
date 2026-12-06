import { criteriaOf, criterionView, formatTrips, interventionLabels, mobilityView, riskCases, type CriterionView } from "../../application/optionsModel";
import type { OptionCandidate, OptionCriterion } from "../../domain/options";
import { StatusBadge } from "../dashboard/StatusBadge";
import { optionsCopy as t } from "../copy/options";
import { optionsUseCopy as u } from "../copy/optionsUse";
import { Button } from "../ui/Button";

const kindLabel = (k: string) => t.risk.kinds[k] ?? k.replace(/_/g, " ");

function RiskBody({ c, v }: { c: OptionCriterion; v: Extract<CriterionView, { kind: "counts" }> }) {
  const cases = riskCases(c);
  return (
    <div className="mt-1 space-y-1.5 text-meta">
      {v.rows.length === 0 ? <p className="text-ink-muted">{t.risk.totalNone}</p> : (
        <ul className="space-y-0.5" aria-label={t.risk.countsTitle}>
          {v.rows.map((r) => (
            <li key={r.kind} className="flex flex-wrap gap-x-2">
              <span className="text-ink">{kindLabel(r.kind)}</span>
              <b className="num font-semibold text-ink">{t.risk.events(r.events)}</b>
              {r.declared > 0 && <span className="text-ink-subtle">{t.risk.declared(r.declared)}</span>}
            </li>
          ))}
        </ul>
      )}
      {cases.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-ink-muted">{t.risk.casesTitle(cases.length)}</summary>
          <ul className="mt-1 space-y-1">
            {cases.map((k) => (
              <li key={k.id}>
                <span className="text-ink">{k.name}</span>
                <span className="text-ink-subtle">{k.comuna ? ` · ${k.comuna}` : ""}{k.distanceM !== null ? ` · ${t.risk.away(k.distanceM)}` : ""}</span>
                {k.links.length > 0 && (
                  <ul className="ml-3 list-disc">
                    {k.links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer noopener" className="text-accent underline underline-offset-2">{l.label}</a></li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-ink-subtle">{t.risk.note}</p>
    </div>
  );
}

/** Un criterio: valor+unidad+procedencia (texto visible), rango P25–P75 y, según el criterio, viajes o conteos de casos. */
export function CriterionRow({ c }: { c: OptionCriterion }) {
  const v = criterionView(c);
  const trips = c.key === "mobility" ? mobilityView(c) : null;
  return (
    <div className="py-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="text-body text-ink">{t.criterionNames[c.key] ?? v.label}</span>
        <StatusBadge status={v.status} />
      </div>
      {v.kind === "value" && (
        <p className="text-body"><b className="num font-semibold text-ink">{v.value}</b>{v.range && <span className="text-meta text-ink-subtle"> · {t.rangeLabel}: {v.range}</span>}{v.noWorks && <span className="block text-meta text-ink-subtle">{t.capexNoWorks}</span>}</p>
      )}
      {v.kind === "none" && <p className="text-body"><b className="font-semibold text-ink-muted">{v.reason}</b>{c.key === "capex" && <span className="block text-meta text-ink-subtle">{t.noComparablesHelp}</span>}</p>}
      {v.kind === "counts" && <RiskBody c={c} v={v} />}
      {trips && (
        <div className="mt-0.5 space-y-0.5 text-meta">
          <p className="num text-ink-muted">
            {t.trips.title}: <b className="font-semibold text-ink">{formatTrips(trips.completed)}</b> {t.trips.completed} · <b className="font-semibold text-ink">{formatTrips(trips.pending)}</b> {t.trips.pending} · <b className="font-semibold text-ink">{formatTrips(trips.requested)}</b> {t.trips.requested}
          </p>
          {!trips.consistent && <p role="alert" className="text-negative">{t.trips.mismatch}</p>}
          {trips.transfer && (
            <div role="status" className="rounded-control bg-warning-soft px-1.5 py-1 text-warning">
              <p className="font-semibold">{t.transfer}</p>
              {trips.alerts.length > 0 && <ul className="list-disc pl-4">{trips.alerts.map((a, i) => <li key={`${a.link}${i}`}>{t.transferAt(a.link, a.reason)}</li>)}</ul>}
            </div>
          )}
        </div>
      )}
      {c.notes.length > 0 && v.kind !== "counts" && <p className="text-meta text-ink-subtle">{c.notes.join(" ")}</p>}
    </div>
  );
}

/** Cómo se ofrece «Usar esta opción»: acción, estado ocupado, o la razón de que no se pueda (nunca un bloqueo mudo). */
export interface OptionUse { onUse: () => void; busy: boolean; disabled: boolean; unavailable: string | null }

/** Opción del frente o dominada. «Usar esta opción» la carga como propuesta (no como medida aprobada). */
export function OptionCard({ option, rank, note, use }: { option: OptionCandidate; rank?: number | null; note?: string; use?: OptionUse }) {
  const ivs = interventionLabels(option);
  return (
    <li className="rounded-control border border-line bg-surface-elevated px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="text-body font-semibold text-ink">{option.label}</h4>
        <span className="text-meta text-ink-subtle">{rank ? `${t.rank(rank)} · ` : ""}{t.origin[option.origin] ?? option.origin}</span>
      </div>
      {note && <p className="text-meta text-ink-muted">{note}</p>}
      <p className="mt-0.5 text-meta text-ink-muted">
        <span className="font-semibold">{t.interventions}:</span> {ivs.length > 0 ? ivs.join("; ") : t.noInterventions}
      </p>
      <div className="mt-1 divide-y divide-line border-t border-line">{criteriaOf(option).map((c) => <CriterionRow key={c.key} c={c} />)}</div>
      {use && (
        <div className="mt-2 border-t border-line pt-2">
          {use.unavailable ? <p className="text-meta text-ink-muted">{use.unavailable}</p> : (
            <>
              <Button variant="secondary" size="sm" busy={use.busy} disabled={use.disabled} onClick={use.onUse} aria-label={u.useAria(option.label)}>{use.busy ? u.using : u.use}</Button>
              <p className="mt-1 text-meta text-ink-subtle">{use.disabled && !use.busy ? u.busyOther : u.note}</p>
            </>
          )}
        </div>
      )}
    </li>
  );
}
