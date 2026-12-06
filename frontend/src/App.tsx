import { useAppState } from "./application/useAppState";
import { readyLayer } from "./application/contextLayers";
import { ComparisonMap } from "./presentation/map/ComparisonMap";
import { Dashboard } from "./presentation/dashboard/Dashboard";
import { StatusBadge } from "./presentation/dashboard/StatusBadge";
import { CromaPanel } from "./presentation/panels/CromaPanel";
import { MistralPanel } from "./presentation/panels/MistralPanel";
import { VpnPanel } from "./presentation/panels/VpnPanel";
import { ExecutiveBriefButton } from "./presentation/panels/ExecutiveBriefButton";

export function App() {
  const s = useAppState();
  const current = s.comparisons[s.selected] ?? null;
  const btn = "rounded px-3 py-1.5 text-sm font-medium disabled:opacity-50";
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 p-4">
        <h1 className="text-xl font-bold">DigitalTwinHIF · Base vs Propuesta</h1>
        <p className="text-sm text-slate-400">Mismos viajes en ambos escenarios. Toda cifra de simulación es <b>supuesto</b> salvo que se indique otra etiqueta.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={s.caseId ?? ""} onChange={(e) => s.setCaseId(e.target.value)}
            className="rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm">
            {s.caseIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
          <button className={`${btn} bg-emerald-600 hover:bg-emerald-500`} disabled={!s.caseId || s.busy.simulate} onClick={() => s.simulate(null)}>
            {s.busy.simulate ? "Simulando…" : "Simular propuesta por defecto"}
          </button>
          <span className="mx-2 text-slate-600">|</span>
          <span className="text-xs text-slate-400">Presets:</span>
          <button className={`${btn} bg-sky-600 text-white hover:bg-sky-500`} onClick={s.presetDemo} disabled={!s.caseId || s.busy.simulate}
            title="Simula la propuesta por defecto, selecciona la carga media, enciende capas (edificios, recorridos, PC207), consulta Croma y calcula VPN">
            Preparar Demo (Carga media + Capas)
          </button>
          <button className={`${btn} bg-slate-700 hover:bg-slate-600`} onClick={s.presetQuick} disabled={!s.caseId || s.busy.simulate}>Demo rápida (simulación + VPN)</button>
          <button className={`${btn} bg-slate-700 hover:bg-slate-600`} onClick={s.presetCase2} disabled={s.busy.simulate}>Caso 2 + Croma</button>
          <span className="mx-2 text-slate-600">|</span>
          <ExecutiveBriefButton s={s} />
        </div>
        {s.detail && (
          <p className="mt-2 text-sm text-slate-300">
            <b>{s.detail.name}</b> <StatusBadge status="supuesto" /> — {s.detail.summary}
            <span className="ml-2 text-xs text-slate-500">Propuesta usada: {s.usedProposal}</span>
          </p>
        )}
      </header>

      {s.error && (
        <div role="alert" className="m-4 flex items-start justify-between rounded border border-red-700 bg-red-950 p-3 text-sm text-red-200">
          <span>{s.error}</span>
          <button onClick={s.clearError} className="ml-4 underline">Cerrar</button>
        </div>
      )}
      {(s.busy.cases || s.busy.case) && <p className="p-4 text-sm text-slate-400">Cargando caso…</p>}

      <main className="grid gap-4 p-4 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          {s.detail && (
            <section className="rounded-lg border border-slate-700 bg-slate-900 p-4">
              <h2 className="mb-2 text-lg font-semibold">Mapa comparativo</h2>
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
            : <p className="rounded border border-slate-700 p-4 text-sm text-slate-400">Ejecuta una simulación para ver KPIs, balance de viajes y alertas.</p>}
        </div>
        <div className="space-y-4">
          <CromaPanel records={s.evidence} loading={!!s.busy.croma} onLoad={() => s.loadCroma()} />
          <MistralPanel draft={s.draft} confirmed={s.confirmed} drafting={!!s.busy.draft} simulating={!!s.busy.simulate}
            onDraft={s.requestDraft} onConfirm={s.setConfirmed} onSimulate={s.simulateConfirmedDraft} />
          <VpnPanel req={s.vpnReq} loading={!!s.busy.vpn} onChange={s.setVpnReq} onCompute={() => s.computeVpn()} />
        </div>
      </main>
    </div>
  );
}
