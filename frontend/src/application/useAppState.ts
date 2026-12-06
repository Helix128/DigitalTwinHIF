import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../infrastructure/api/client";
import { allLayers, CONTEXT_LAYER_KEYS, normalizeLayer, pickLayerName, type ContextLayerKey, type ContextLayers } from "./contextLayers";
import type {
  CaseDetail, ComparisonResult, DelayVpnRequest, DelayVpnResponse, EvidenceRecord, ProposalPatch,
} from "../domain/types";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Request VPN por defecto del caso (sin `data_status`, que no es parámetro del endpoint). */
const vpnReqFrom = (d: CaseDetail): DelayVpnRequest => {
  const { data_status: _ds, ...req } = d.financial_defaults;
  void _ds;
  return req;
};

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
  /** Capas encendidas en el mapa. PC207 visible por defecto (ficha publicada, dato clave de la demo). */
  const [ctxVisible, setCtxVisible] = useState<Partial<Record<ContextLayerKey, boolean>>>({ stops: true });
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  /** Error global con la acción que lo produjo: una acción solo limpia su propio error, no el de otra. */
  const [err, setErr] = useState<{ key: string; message: string } | null>(null);
  const detailRef = useRef<{ id: string; p: Promise<CaseDetail> } | null>(null);
  const vpnReqRef = useRef<DelayVpnRequest | null>(null);
  vpnReqRef.current = vpnReq;
  const layersRef = useRef(layers);
  layersRef.current = layers;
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
    setBusy((b) => ({ ...b, [key]: true })); setErr((x) => (x?.key === key ? null : x));
    try { return await fn(); }
    catch (e) { setErr({ key, message: msg(e) }); return undefined; }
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
    setVpnReq(null); // evita calcular VPN con los supuestos del caso anterior
    const p = api.getCase(caseId);
    detailRef.current = { id: caseId, p };
    run("case", async () => {
      const d = await p;
      if (my !== seq.current) return;
      setDetail(d);
      setVpnReq(vpnReqFrom(d));
    });
  }, [caseId, run]);

  const simulate = useCallback(async (proposal: ProposalPatch | null = null, id = caseId) => {
    if (!id) return;
    const r = await run("simulate", () =>
      api.compare({ case_id: id, demand_id: null, dt_s: 5, record_timeline: true, proposal }));
    if (!r || !isCurrent(id)) return undefined;
    setComparisons(r); setSelected(r.length > 1 ? 1 : 0); setUsedPatch(proposal); setUsedProposal(proposal ? `${proposal.name} (confirmada por humano)` : "default_proposal");
    return r;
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

  /** Detalle del caso `id` (espera la carga en curso); null si falló o el caso ya cambió. */
  const waitDetail = async (id: string): Promise<CaseDetail | null> => {
    const cur = detailRef.current;
    if (!cur || cur.id !== id) return null;
    try { const d = await cur.p; return isCurrent(id) ? d : null; } catch { return null; }
  };
  /** VPN tras esperar el detalle: antes se saltaba en silencio si el caso aún no había cargado. */
  const vpnAfterDetail = async (id: string) => {
    const d = await waitDetail(id);
    if (!d || !isCurrent(id)) return;
    await computeVpn(vpnReqRef.current ?? vpnReqFrom(d));
  };

  /** Presets 1-clic */
  const presetQuick = useCallback(async () => {
    const id = caseRef.current;
    if (!id) return;
    await simulate(null, id);
    await vpnAfterDetail(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulate, computeVpn]);

  /** "Preparar Demo": simula, deja seleccionada la carga media, enciende capas disponibles, Croma y VPN. */
  const presetDemo = useCallback(async () => {
    const id = caseRef.current;
    if (!id) return;
    // Vías OSM solo donde no hay edificios (El Cortijo): en Costanera el fondo Positron ya dibuja las calles.
    setCtxVisible({ buildings: true, bus: true, stops: true, ways: layersRef.current.buildings.status === "unavailable" });
    const [r] = await Promise.all([simulate(null, id), loadCroma(id)]);
    if (!r || !isCurrent(id)) return;
    const media = r.findIndex((c) => /media/i.test(c.demand_label));
    if (media >= 0) setSelected(media);
    await vpnAfterDetail(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulate, loadCroma, computeVpn]);
  const presetCase2 = useCallback(async () => {
    const id = "costanera_holanda_hospital";
    setCaseId(id);
    await Promise.all([simulate(null, id), loadCroma(id)]);
  }, [simulate, loadCroma]);

  return {
    caseIds, caseId, setCaseId, detail, comparisons, selected, setSelected, usedProposal, evidence,
    vpnReq, setVpnReq, vpn, vpnUsedReq, usedPatch, layers, ctxVisible, setCtxVisible, draft, confirmed, setConfirmed, busy,
    error: err?.message ?? null, clearError: () => setErr(null),
    simulate, loadCroma, computeVpn, requestDraft, simulateConfirmedDraft, presetQuick, presetCase2, presetDemo,
  };
}
export type AppState = ReturnType<typeof useAppState>;
