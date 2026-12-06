import { useEffect, useMemo, useState } from "react";
import { Link, navigate, useRoute } from "../../application/router";
import { useAppState } from "../../application/useAppState";
import { readyLayer } from "../../application/contextLayers";
import { useSuggestions } from "../../application/useSuggestions";
import { linkCodes } from "../../application/labels";
import { ComparisonMap } from "../map/ComparisonMap";
import { ExecutiveBriefButton } from "../panels/ExecutiveBriefButton";
import { TaskPanel } from "./TaskPanel";
import { AnswerPanel } from "./AnswerPanel";
import { NewProjectDialog } from "./NewProjectDialog";
import { IconAlert, IconCheck, IconClose, Mark } from "../ui/icons";
import { OptimizerPanel } from "./OptimizerPanel";
import { CalibrationPanel } from "./CalibrationPanel";

const caseLabel = (id: string) => id.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** Mesa de trabajo: tarea (izq.) · escenario con mapas (centro) · respuesta (der.). En pantallas angostas: mapa arriba y hoja Probar/Resultado. */
export function Workspace() {
  const { query } = useRoute();
  const s = useAppState(query.get("p"));
  const current = s.comparisons[s.selected] ?? null;
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const [wizard, setWizard] = useState(() => query.get("nuevo") === "1");
  const [sheet, setSheet] = useState<"probar" | "resultado">("probar");
  const codes = useMemo(() => linkCodes(s.detail?.network.links.map((l) => l.id) ?? []), [s.detail]);
  const mine = (s.projects ?? []).filter((p) => p.kind === "user");
  const curProj = s.projects?.find((p) => p.id === s.projectId) ?? null;
  const selectValue = !s.projects ? s.caseId ?? "" : curProj?.kind === "user" ? curProj.id : s.caseId ?? "";
  const suggestions = useSuggestions(s.detail, s.projectId, curProj?.kind === "user", s.comparisons[s.comparisons.length > 1 ? 1 : 0] ?? null);
  const busySim = !!s.busy.simulate;
  const hasResult = s.comparisons.length > 0;
  // En pantallas angostas, al llegar la respuesta se muestra sola.
  useEffect(() => { if (hasResult) setSheet("resultado"); }, [hasResult]);
  useEffect(() => { setSheet("probar"); }, [s.caseId]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface">
      <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface-elevated px-3 py-1.5 sm:h-12 sm:flex-nowrap sm:py-0 sm:px-4">
        <Link to="/" className="flex items-center gap-2 text-ink" aria-label="Remus, ir al inicio">
          <Mark />
          <h1 className="label hidden items-baseline gap-1.5 sm:flex"><span className="text-[1rem] font-semibold">Remus</span><span className="hidden text-2xs font-medium text-ink-subtle lg:inline">impulsado por Karp</span></h1>
        </Link>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm sm:flex-none">
          <span className="label text-ink-muted">{s.projects ? "Proyecto" : "Caso"}</span>
          <select value={selectValue} onChange={(e) => { s.selectEntry(e.target.value); navigate(`/mesa?p=${encodeURIComponent(e.target.value)}`, { replace: true }); }} className="field label min-h-8 min-w-0 flex-1 truncate px-2 text-[0.9375rem] sm:max-w-[18rem] sm:flex-none">
            {s.projects ? (
              <>
                {/* Las demos usan `label` (sin texto interno) para que el nombre del caso exista una sola vez como texto de página: el del título del escenario. */}
                <optgroup label="Demos">
                  {s.projects.filter((p) => p.kind === "demo").map((p) => <option key={p.id} value={p.base_case_id} label={p.name} />)}
                </optgroup>
                {mine.length > 0 && <optgroup label="Mis proyectos">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
              </>
            ) : s.caseIds.map((id) => <option key={id} value={id}>{caseLabel(id)}</option>)}
          </select>
        </label>
        {s.projects && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWizard(true)}>Nuevo proyecto</button>}
        <nav aria-label="Principal" className="flex items-center gap-1 sm:ml-auto">
          <Link to="/proyectos" className="btn btn-ghost btn-sm">Proyectos</Link>
          <Link to="/admin" className="btn btn-ghost btn-sm">Administración</Link>
        </nav>
        <div className="w-full sm:w-auto"><ExecutiveBriefButton s={s} /></div>
      </header>

      {s.notice && (
        <div role="status" className="flex shrink-0 items-start gap-2 border-b border-positive/40 bg-positive-soft px-4 py-2 text-sm text-ink">
          <IconCheck className="mt-0.5 shrink-0 text-positive" /> <span className="min-w-0 flex-1">{s.notice}</span>
          <button type="button" onClick={s.clearNotice} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
        </div>
      )}
      {s.error && (
        <div role="alert" className="flex shrink-0 items-start gap-2 border-b border-negative/40 bg-negative-soft px-4 py-2 text-sm text-ink">
          <IconAlert className="mt-0.5 shrink-0 text-negative" /> <span className="min-w-0 flex-1">{s.error}</span>
          <button type="button" onClick={s.clearError} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[58dvh_auto_minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)_22rem] min-[1440px]:grid-cols-[22rem_minmax(0,1fr)_24rem] lg:grid-rows-1">
        <main aria-label="Escenario" className="order-1 flex min-h-0 min-w-0 flex-col lg:order-2 lg:border-x lg:border-line">
          <div className="shrink-0 border-b border-line px-3 py-1.5">
            {s.detail ? (
              <p className="truncate text-[0.9375rem]"><b className="font-semibold text-ink">{s.detail.name}</b>
                {(s.projectDetail?.assumption_overrides?.length ?? 0) > 0 && (
                  <button type="button" className="ml-2 rounded-[3px] bg-accent-soft px-1.5 text-[0.75rem] font-semibold text-ink underline" onClick={() => { const d = document.getElementById("calib") as HTMLDetailsElement | null; if (d) { d.open = true; setSheet("probar"); d.scrollIntoView({ block: "start" }); } }}>
                    {s.projectDetail!.assumption_overrides!.length} supuestos ajustados
                  </button>
                )}</p>
            ) : <p className="text-sm text-ink-muted" aria-live="polite">{s.busy.cases || s.busy.case ? "Cargando caso…" : "Elige un caso en la barra superior."}</p>}
          </div>
          <div className="min-h-0 flex-1">
            {s.detail && (
              <ComparisonMap network={s.detail.network} comparison={current} simulating={busySim}
                buildingsGeoJson={readyLayer(s.layers.buildings)?.fc ?? null}
                censoGeoJson={readyLayer(s.layers.censo)?.fc ?? null}
                busRoutesGeoJson={readyLayer(s.layers.bus)?.fc ?? null}
                waysGeoJson={readyLayer(s.layers.ways)?.fc ?? null}
                stopsGeoJson={readyLayer(s.layers.stops)?.fc ?? null}
                contextVisible={s.ctxVisible} onContextVisibleChange={s.setCtxVisible}
                layerStatus={s.layers} highlightId={hoverLink} onHoverLink={setHoverLink} />
            )}
          </div>
        </main>

        <div role="tablist" aria-label="Hoja de trabajo" className="order-2 flex border-y border-line bg-surface-elevated lg:hidden">
          {([["probar", "Probar"], ["resultado", "Resultado"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={sheet === k} onClick={() => setSheet(k)}
              className={`label min-h-11 flex-1 border-b-2 text-[0.9375rem] ${sheet === k ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted"}`}>{l}</button>
          ))}
        </div>

        <aside aria-label="Tarea" className={`order-3 min-h-0 overflow-y-auto overscroll-contain bg-surface-elevated lg:order-1 lg:block ${sheet === "probar" ? "block" : "hidden"}`}>
          <TaskPanel caseReady={!!s.detail} caseSummary={s.detail?.summary ?? null} suggestions={suggestions} defaultProposal={s.detail?.default_proposal ?? null} usedProposal={s.usedProposal} hasResult={hasResult}
            draft={s.draft} pipeline={s.pipeline} confirmed={s.confirmed} drafting={!!s.busy.draft} simulating={busySim}
            onDraft={s.requestDraft} onConfirm={s.setConfirmed} onSimulateDraft={s.simulateConfirmedDraft}
            onSimulateDefault={() => s.simulate(null)} onDemo={s.presetDemo} extra={<><OptimizerPanel detail={s.detail} running={!!s.busy.optimize} simulating={busySim} result={s.optResult} onRun={s.optimize} /><CalibrationPanel caseId={s.caseId} projectId={s.projectId} detail={s.detail} project={s.projectDetail} applying={!!s.busy.calib} simulating={busySim} onApply={s.applyCalibration} /></>} project={s.projectDetail} onReload={s.reloadSaved} onRefine={s.requestRefine} />
        </aside>

        <aside aria-label="Respuesta" className={`order-4 min-h-0 overflow-y-auto overscroll-contain bg-surface-elevated lg:order-3 lg:block ${sheet === "resultado" ? "block" : "hidden"}`}>
          <AnswerPanel comparisons={s.comparisons} selected={s.selected} onSelect={s.setSelected} simulating={busySim}
            codes={codes} highlightId={hoverLink} onHoverLink={setHoverLink}
            vpnReq={s.vpnReq} vpnUsedReq={s.vpnUsedReq} vpn={s.vpn} vpnLoading={!!s.busy.vpn} onVpnChange={s.setVpnReq} onVpnCompute={() => s.computeVpn()}
            evidence={s.evidence} evidenceLoading={!!s.busy.croma} onLoadEvidence={() => s.loadCroma()}
            pack={s.pack} gathering={!!s.busy.gather} onGather={s.gatherEvidence} />
        </aside>
      </div>
      {wizard && s.projects && <NewProjectDialog projects={s.projects} busy={!!s.busy.project} onClose={() => { setWizard(false); if (query.get("nuevo")) navigate(query.get("p") ? `/mesa?p=${encodeURIComponent(query.get("p")!)}` : "/mesa", { replace: true }); }} onCreate={s.createProject} />}
    </div>
  );
}
