import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../infrastructure/api/client";
import { allLayers, CONTEXT_LAYER_KEYS, normalizeLayer, pickLayerName, type ContextLayers } from "./contextLayers";
import type {
  CaseDetail, ComparisonResult, DelayVpnRequest, DelayVpnResponse, EvidenceRecord, ProposalPatch,
} from "../domain/types";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useAppState() {
  const [caseIds, setCaseIds] = useState<string[]>([]);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [comparisons, setComparisons] = useState<ComparisonResult[]>([]);
  const [selected, setSelected] = useState(1);
  const [usedProposal, setUsedProposal] = useState<string>("default_proposal");
  const [evidence, setEvidence] = useState<EvidenceRecord[]>([]);
  const [vpnReq, setVpnReq] = useState<DelayVpnRequest | null>(null);
  const [vpn, setVpn] = useState<DelayVpnResponse | null>(null);
  /** Request con el que se calculó `vpn` (los sliders pueden haber cambiado después). */
  const [vpnUsedReq, setVpnUsedReq] = useState<DelayVpnRequest | null>(null);
  /** ProposalPatch efectivamente simulado (null = default_proposal del caso). */
  const [usedPatch, setUsedPatch] = useState<ProposalPatch | null>(null);
  const [draft, setDraft] = useState<ProposalPatch | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [layers, setLayers] = useState<ContextLayers>(() => allLayers("loading"));
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  /** Caso vigente: toda respuesta asíncrona de otro caso se descarta (evita mezclar casos). */
  const caseRef = useRef<string | null>(null);
  const isCurrent = (id: string) => id === caseRef.current;

  /** Capas Pass 1: fallos por capa no bloquean la app ni pisan el error global. */
  const loadLayers = (id: string) => {
    api.listLayers(id).then((info) => {
      if (!isCurrent(id)) return;
      for (const key of CONTEXT_LAYER_KEYS) {
        const name = pickLayerName(key, info);
        if (!name) { setLayers((l) => ({ ...l, [key]: { status: "unavailable" } })); continue; }
        api.getLayer(id, name).then(
          (raw) => { if (isCurrent(id)) setLayers((l) => ({ ...l, [key]: { status: "ready", layer: normalizeLayer(name, raw) } })); },
        ).catch((e: unknown) => { if (isCurrent(id)) setLayers((l) => ({ ...l, [key]: { status: "error", message: msg(e) } })); });
      }
    }).catch((e: unknown) => {
      if (!isCurrent(id)) return;
      const m = msg(e);
      setLayers(Object.fromEntries(CONTEXT_LAYER_KEYS.map((k) => [k, { status: "error", message: m }])) as ContextLayers);
    });
  };

  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy((b) => ({ ...b, [key]: true })); setError(null);
    try { return await fn(); }
    catch (e) { setError(msg(e)); return undefined; }
    finally { setBusy((b) => ({ ...b, [key]: false })); }
  }, []);

  useEffect(() => {
    run("cases", async () => {
      const ids = await api.listCases();
      setCaseIds(ids);
      if (ids.length) setCaseId(ids.includes("costanera_nueva_tajamar") ? "costanera_nueva_tajamar" : ids[0]);
    });
  }, [run]);

  useEffect(() => {
    if (!caseId) return;
    const my = ++seq.current;
    caseRef.current = caseId;
    setDetail(null);
    setLayers(allLayers("loading"));
    loadLayers(caseId);
    setComparisons([]); setEvidence([]); setDraft(null); setConfirmed(false); setVpn(null); setVpnUsedReq(null); setUsedPatch(null); setUsedProposal("default_proposal");
    run("case", async () => {
      const d = await api.getCase(caseId);
      if (my !== seq.current) return;
      setDetail(d);
      const { data_status: _ds, ...req } = d.financial_defaults;
      void _ds;
      setVpnReq(req);
    });
  }, [caseId, run]);

  const simulate = useCallback(async (proposal: ProposalPatch | null = null, id = caseId) => {
    if (!id) return;
    const r = await run("simulate", () =>
      api.compare({ case_id: id, demand_id: null, dt_s: 5, record_timeline: true, proposal }));
    if (r && isCurrent(id)) { setComparisons(r); setSelected(r.length > 1 ? 1 : 0); setUsedPatch(proposal); setUsedProposal(proposal ? `${proposal.name} (confirmada por humano)` : "default_proposal"); }
  }, [caseId, run]);

  const loadCroma = useCallback(async (id = caseId) => {
    if (!id) return;
    const r = await run("croma", () => api.croma(id));
    if (r && isCurrent(id)) setEvidence(r);
  }, [caseId, run]);

  const computeVpn = useCallback(async (req: DelayVpnRequest | null = vpnReq) => {
    if (!req) return;
    const id = caseRef.current;
    const r = await run("vpn", () => api.vpn(req));
    if (r && id && isCurrent(id)) { setVpn(r); setVpnUsedReq(req); }
  }, [vpnReq, run]);

  const requestDraft = useCallback(async (prompt: string, pdf: File | null) => {
    if (!caseId) return;
    setDraft(null); setConfirmed(false);
    const id = caseId;
    const d = await run("draft", () => api.draftProposal(id, prompt, pdf));
    if (d && isCurrent(id)) setDraft(d);
  }, [caseId, run]);

  const simulateConfirmedDraft = useCallback(async () => {
    if (!draft || !confirmed) return;
    await simulate({ ...draft, confirmed_by_human: true });
  }, [draft, confirmed, simulate]);

  /** Presets 1-clic */
  const presetQuick = useCallback(async () => {
    await simulate(null);
    await computeVpn();
  }, [simulate, computeVpn]);
  const presetCase2 = useCallback(async () => {
    const id = "costanera_holanda_hospital";
    setCaseId(id);
    await Promise.all([simulate(null, id), loadCroma(id)]);
  }, [simulate, loadCroma]);

  return {
    caseIds, caseId, setCaseId, detail, comparisons, selected, setSelected, usedProposal, evidence,
    vpnReq, setVpnReq, vpn, vpnUsedReq, usedPatch, layers, draft, confirmed, setConfirmed, busy, error, clearError: () => setError(null),
    simulate, loadCroma, computeVpn, requestDraft, simulateConfirmedDraft, presetQuick, presetCase2,
  };
}
export type AppState = ReturnType<typeof useAppState>;
