import { useState } from "react";
import { useAppState } from "./application/useAppState";
import { readyLayer } from "./application/contextLayers";
import { ComparisonMap } from "./presentation/map/ComparisonMap";
import { Dashboard } from "./presentation/dashboard/Dashboard";
import { StatusBadge } from "./presentation/dashboard/StatusBadge";
import { CromaPanel } from "./presentation/panels/CromaPanel";
import { MistralPanel } from "./presentation/panels/MistralPanel";
import { VpnPanel } from "./presentation/panels/VpnPanel";
import { ExecutiveBriefButton } from "./presentation/panels/ExecutiveBriefButton";
import { QuickGuide } from "./presentation/panels/QuickGuide";
import { IconAlert, IconHelp } from "./presentation/ui/icons";
import { RemusLockup } from "./components/brand/RemusMark";

const GUIDE_KEY = "dthif.guide.hidden.v1";
const readGuideHidden = () => { try { return localStorage.getItem(GUIDE_KEY) === "1"; } catch { return false; } };
const caseLabel = (id: string) => id.replace(/_/g, " ");

export function App() {
  const s = useAppState();
  const current = s.comparisons[s.selected] ?? null;
  const [guideHidden, setGuideHidden] = useState(readGuideHidden);
  const setGuide = (hidden: boolean) => {
    setGuideHidden(hidden);
    try { localStorage.setItem(GUIDE_KEY, hidden ? "1" : "0"); } catch { /* almacenamiento no disponible */ }
  };
  const busySim = !!s.busy.simulate;

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-surface-elevated/60 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h1 className="flex items-center gap-3 text-xl font-bold">
              <span aria-hidden="true"><RemusLockup height={26} /></span>
              <span className="sr-only">REMUS · Base vs Propuesta</span>
            </h1>
            <p className="mt-0.5 max-w-[75ch] text-sm text-ink-muted">
              Compara la situación actual de un cruce con una propuesta de rediseño, con exactamente los mismos viajes.
              Las cifras de simulación son <b className="font-semibold text-ink">supuesto</b> salvo otra etiqueta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExecutiveBriefButton s={s} />
            <button type="button" className="btn btn-ghost" onClick={() => setGuide(!guideHidden)} aria-expanded={!guideHidden} aria-controls="quick-guide">
              <IconHelp /> Cómo leer esta demo
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Acciones de simulación">
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            Caso
            <select value={s.caseId ?? ""} onChange={(e) => s.setCaseId(e.target.value)} className="field max-w-[16rem] px-2 py-1.5 text-sm">
              {s.caseIds.map((id) => <option key={id} value={id}>{caseLabel(id)}</option>)}
            </select>
          </label>
          <button className="btn btn-primary" onClick={s.presetDemo} disabled={!s.caseId || busySim}
            title="Simula la propuesta por defecto, selecciona la carga media, enciende capas (edificios, recorridos, PC207), consulta Croma y calcula VPN">
            Preparar Demo (Carga media + Capas)
          </button>
          <button className="btn btn-secondary" disabled={!s.caseId || busySim} onClick={() => s.simulate(null)}>
            {busySim ? "Simulando…" : "Simular propuesta por defecto"}
          </button>
          <span aria-hidden className="mx-1 hidden h-5 w-px bg-line sm:block" />
          <button className="btn btn-ghost" onClick={s.presetQuick} disabled={!s.caseId || busySim}
            title="Simula y calcula el VPN con los parámetros del caso">Demo rápida (simulación + VPN)</button>
          <button className="btn btn-ghost" onClick={s.presetCase2} disabled={busySim}
            title="Cambia al caso Holanda–Hospital, simula y consulta Croma">Caso 2 + Croma</button>
        </div>

        {s.detail && (
          <div className="mt-3 text-sm text-ink-muted">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b className="font-semibold text-ink">{s.detail.name}</b>
              <StatusBadge status="supuesto" />
              <span className="text-xs text-ink-subtle">Propuesta simulada: {s.usedProposal}</span>
            </p>
            <p className="mt-0.5 max-w-[110ch]">{s.detail.summary}</p>
          </div>
        )}
      </header>

      {!guideHidden && <QuickGuide onClose={() => setGuide(true)} />}

      {s.error && (
        <div role="alert" className="mx-4 mt-4 flex items-start justify-between gap-4 rounded-panel border border-negative/50 bg-negative-soft p-3 text-sm text-ink sm:mx-6">
          <span className="flex gap-2"><IconAlert className="mt-0.5 shrink-0 text-negative" /> {s.error}</span>
          <button onClick={s.clearError} className="btn btn-ghost px-2 py-0.5 text-xs">Cerrar</button>
        </div>
      )}
      {(s.busy.cases || s.busy.case) && <p className="px-4 pt-4 text-sm text-ink-muted sm:px-6" aria-live="polite">Cargando caso…</p>}

      <main className="grid gap-4 p-4 sm:p-6 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
        <div className="min-w-0 space-y-4">
          {s.detail && (
            <section className="panel p-4" aria-labelledby="map-title">
              <h2 id="map-title" className="mb-3 text-lg font-semibold">Dónde se forman las colas</h2>
              {/* Capas Pass 1 reales (GET /api/cases/{id}/layers/{name}); las no servidas por el caso quedan deshabilitadas. */}
              <ComparisonMap network={s.detail.network} comparison={current} defaultMode="side"
                buildingsGeoJson={readyLayer(s.layers.buildings)?.fc ?? null}
                censoGeoJson={readyLayer(s.layers.censo)?.fc ?? null}
                busRoutesGeoJson={readyLayer(s.layers.bus)?.fc ?? null}
                waysGeoJson={readyLayer(s.layers.ways)?.fc ?? null}
                stopsGeoJson={readyLayer(s.layers.stops)?.fc ?? null}
                contextVisible={s.ctxVisible} onContextVisibleChange={s.setCtxVisible}
                layerStatus={s.layers} />
            </section>
          )}
          {s.comparisons.length > 0
            ? <Dashboard comparisons={s.comparisons} selected={s.selected} onSelect={s.setSelected} vpn={s.vpn} />
            : (
              <section className="panel p-5 text-sm text-ink-muted">
                <h2 className="text-base font-semibold text-ink">Aún no hay resultados</h2>
                <p className="mt-1 max-w-[65ch]">
                  Presiona «Preparar Demo» o «Simular propuesta por defecto». Verás la demora total, las colas por acceso,
                  el balance de viajes y si la propuesta traslada la fila a otro cruce.
                </p>
              </section>
            )}
        </div>
        <aside className="grid min-w-0 content-start gap-4 md:grid-cols-2 xl:grid-cols-1" aria-label="Palancas: evidencia, IA y costo del atraso">
          <CromaPanel records={s.evidence} loading={!!s.busy.croma} onLoad={() => s.loadCroma()} />
          <VpnPanel req={s.vpnReq} usedReq={s.vpnUsedReq} hasResult={!!s.vpn} loading={!!s.busy.vpn} onChange={s.setVpnReq} onCompute={() => s.computeVpn()} />
          <MistralPanel draft={s.draft} confirmed={s.confirmed} drafting={!!s.busy.draft} simulating={busySim}
            onDraft={s.requestDraft} onConfirm={s.setConfirmed} onSimulate={s.simulateConfirmedDraft} />
        </aside>
      </main>
    </div>
  );
}
