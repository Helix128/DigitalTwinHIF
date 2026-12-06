import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { assessAll, type ComparisonIntegrity } from "../domain/comparisonIntegrity";
import { shortLoad } from "./labels";
import { api, type Accepted } from "../infrastructure/api/client";
import { allLayers, buildRedCoverageLayer, CONTEXT_LAYER_KEYS, normalizeLayer, pickLayerName, type ContextLayerKey, type ContextLayers } from "./contextLayers";
import type {
  CaseDetail, ComparisonResult, DelayVpnRequest, DelayVpnResponse, DraftPipeline, EvidencePack, EvidenceRecord, OptimizeOptions, OptimizeResult, ProjectDetail, ProjectSummary, ProposalPatch, SavedProposal,
} from "../domain/types";

interface SimMeta { origin?: "manual" | "ia" | "caso" | "optimizador"; fromHistory?: boolean }
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Request VPN por defecto del caso (sin `data_status`, que no es parámetro del endpoint). */
const vpnReqFrom = (d: CaseDetail): DelayVpnRequest => {
  const { data_status: _ds, ...req } = d.financial_defaults;
  void _ds;
  return req;
};

/** `initialEntry`: id de demo (caso base), de proyecto propio o de caso; sin él se usa el caso por defecto. */
export function useAppState(initialEntry: string | null = null) {
  const initialRef = useRef(initialEntry);
  const [caseIds, setCaseIds] = useState<string[]>([]);
  const [caseId, setCaseId] = useState<string | null>(null);
  /** null = sin API de proyectos (backend viejo): se usa la lista de casos como antes. */
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const projectRef = useRef<ProjectDetail | null>(null);
  projectRef.current = projectDetail;
  const projIdRef = useRef<string | null>(null);
  projIdRef.current = projectId;
  const projectsRef = useRef<ProjectSummary[] | null>(null);
  projectsRef.current = projects;
  const [notice, setNotice] = useState<string | null>(null);
  /** Contrato: id pedido en la URL que no existe (ni proyecto ni caso). La UI debe avisar y ofrecer elegir. */
  const [entryNotFound, setEntryNotFound] = useState<string | null>(null);
  const resim = useRef(false);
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
  const [pipeline, setPipeline] = useState<DraftPipeline | null>(null);
  const [optResult, setOptResult] = useState<OptimizeResult | null>(null);
  const [pack, setPack] = useState<EvidencePack | null>(null);
  const [layers, setLayers] = useState<ContextLayers>(() => allLayers("loading"));
  /** Capas encendidas en el mapa. PC207 visible por defecto (ficha publicada, dato clave de la demo). */
  const [ctxVisible, setCtxVisible] = useState<Partial<Record<ContextLayerKey, boolean>>>({ stops: true });
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  /** Error global con la acción que lo produjo: una acción solo limpia su propio error, no el de otra. */
  const [err, setErr] = useState<{ key: string; message: string } | null>(null);
  const detailRef = useRef<{ id: string; p: Promise<CaseDetail> } | null>(null);
  const usedPatchRef = useRef<ProposalPatch | null>(null);
  const vpnReqRef = useRef<DelayVpnRequest | null>(null);
  vpnReqRef.current = vpnReq;
  usedPatchRef.current = usedPatch;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const seq = useRef(0);
  const comparisonsLen = useRef(0);
  comparisonsLen.current = comparisons.length;
  const selectedRef = useRef(1);
  selectedRef.current = selected;
  /** Caso vigente: toda respuesta asíncrona de otro caso se descarta (evita mezclar casos). */
  const caseRef = useRef<string | null>(null);
  const isCurrent = (id: string) => id === caseRef.current;

  /** Capas Pass 1: fallos por capa no bloquean la app ni pisan el error global. */
  const loadLayers = (id: string) => {
    api.listLayers(id).then((info) => {
      if (!isCurrent(id)) return;
      for (const key of CONTEXT_LAYER_KEYS) {
        if (key === "redCoverage") continue; // derivada de `stops`
        const name = pickLayerName(key, info);
        if (!name) {
          setLayers((l) => ({
            ...l,
            [key]: { status: "unavailable" },
            ...(key === "stops" ? { redCoverage: { status: "unavailable" } } : {}),
          }));
          continue;
        }
        api.getLayer(id, name).then(
          (raw) => {
            if (!isCurrent(id)) return;
            const layer = normalizeLayer(name, raw);
            if (key === "stops") {
              const cov = buildRedCoverageLayer(layer);
              setLayers((l) => ({
                ...l,
                stops: { status: "ready", layer },
                redCoverage: cov ? { status: "ready", layer: cov } : { status: "unavailable" },
              }));
            } else {
              setLayers((l) => ({ ...l, [key]: { status: "ready", layer } }));
            }
          },
        ).catch((e: unknown) => {
          if (!isCurrent(id)) return;
          const m = msg(e);
          setLayers((l) => ({
            ...l,
            [key]: { status: "error", message: m },
            ...(key === "stops" ? { redCoverage: { status: "error", message: m } } : {}),
          }));
        });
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
      const plist = await api.listProjects().catch(() => null);
      setCaseIds(ids);
      setProjects(plist);
      const want = initialRef.current;
      const hit = want ? plist?.find((x) => x.id === want) ?? plist?.find((x) => x.kind === "demo" && x.base_case_id === want) : null;
      if (hit && ids.includes(hit.base_case_id)) {
        setCaseId(hit.base_case_id);
        setProjectId(hit.id);
      } else if (want && ids.includes(want)) {
        setCaseId(want);
        setProjectId(plist?.find((x) => x.kind === "demo" && x.base_case_id === want)?.id ?? null);
      } else if (ids.length) {
        if (want) setEntryNotFound(want);
        const first = ids.includes("costanera_nueva_tajamar") ? "costanera_nueva_tajamar" : ids[0];
        setCaseId(first);
        setProjectId(plist?.find((x) => x.kind === "demo" && x.base_case_id === first)?.id ?? null);
      }
    });
  }, [run]);

  useEffect(() => {
    if (!caseId) return;
    const my = ++seq.current;
    caseRef.current = caseId;
    setDetail(null);
    setLayers(allLayers("loading"));
    loadLayers(caseId);
    setComparisons([]); setEvidence([]); setOptResult(null); setPack(null); setDraft(null); setPipeline(null); setConfirmed(false); setVpn(null); setVpnUsedReq(null); setUsedPatch(null); setUsedProposal("default_proposal");
    setVpnReq(null); // evita calcular VPN con los supuestos del caso anterior
    setProjectDetail(null);
    const proj = projectId ? projectsRef.current?.find((x) => x.id === projectId) ?? null : null;
    if (proj) api.getProject(proj.id).then((d) => { if (my === seq.current) setProjectDetail(d); }).catch(() => undefined);
    const isUserProj = proj?.kind === "user" || (!!projectId && !projectId.startsWith("demo:") && !projectId.startsWith("tpl:"));
    if (isUserProj && projectId) {
      api.latestEvidencePack(projectId).then((pk) => { if (my === seq.current && pk) setPack(pk); }).catch(() => undefined);
    }
    const p = isUserProj && projectId
      ? api.getEffectiveCase(projectId).catch(() => api.getCase(caseId))
      : api.getCase(caseId);
    detailRef.current = { id: caseId, p };
    run("case", async () => {
      const d = await p;
      if (my !== seq.current) return;
      setDetail(d);
      setEvidence(d.evidence);
      setVpnReq(vpnReqFrom(d));
    });
  }, [caseId, projectId, run]);

  /** En un proyecto propio: guarda la propuesta probada y la corrida (fallos silenciosos: no bloquean la simulación). */
  const persist = async (id: string, r: ComparisonResult[], proposal: ProposalPatch | null, meta: SimMeta) => {
    const proj = projectRef.current;
    if (!proj || !proj.editable || proj.base_case_id !== id) return;
    try {
      const patch = proposal ?? (await detailRef.current?.p)?.default_proposal;
      if (!patch) return;
      let latest: ProjectDetail | null = null;
      if (!meta.fromHistory) latest = await api.saveProposal(proj.id, patch.name, meta.origin ?? (proposal ? "manual" : "caso"), patch);
      const c = r[r.length > 1 ? 1 : 0];
      latest = await api.saveRun(proj.id, patch.id, {
        delta_delay_pct: c.delta_delay_pct, delta_delay_veh_min: c.delta_delay_veh_min, delta_completed_trips: c.delta_completed_trips,
        base_delay_veh_min: c.base.total_delay_veh_min, proposal_delay_veh_min: c.proposal.total_delay_veh_min,
      }, shortLoad(c.demand_label));
      if (isCurrent(id) && projectRef.current?.id === proj.id) setProjectDetail(latest);
      refreshProjects();
    } catch { /* el historial es accesorio */ }
  };

  /** En proyectos propios se envía siempre project_id: el backend simula con sus supuestos ajustados. */
  const userProject = (id: string): { project_id?: string } => {
    const pid = projIdRef.current;
    const pr = pid ? projectsRef.current?.find((x) => x.id === pid) : null;
    return pr && pr.kind === "user" && pr.base_case_id === id ? { project_id: pr.id } : {};
  };

  const simulate = useCallback(async (proposal: ProposalPatch | null = null, id = caseId, meta: SimMeta = {}) => {
    if (!id) return;
    const r = await run("simulate", () =>
      api.compare({ case_id: id, ...userProject(id), demand_id: null, dt_s: 5, record_timeline: true, proposal }));
    if (!r || !isCurrent(id)) return undefined;
    setOptResult(null);
    setComparisons(r); setSelected(r.length > 1 ? 1 : 0); setUsedPatch(proposal); setUsedProposal(proposal ? `${proposal.name} (confirmada por humano)` : "default_proposal");
    void persist(id, r, proposal, meta);
    return r;
  }, [caseId, run]);

  /** Optimizador semafórico: carga la comparación del plan encontrado como cualquier simulación (estado + mapas). */
  const optimize = useCallback(async (opts: OptimizeOptions) => {
    const id = caseRef.current;
    if (!id) return;
    const profiles = detailRef.current ? (await detailRef.current.p.catch(() => null))?.demand_profiles ?? [] : [];
    // Misma carga que se está mirando (el orden de comparaciones sigue al de perfiles); si no, la carga media.
    const demand = profiles.length ? profiles[profiles.length === comparisonsLen.current ? Math.min(selectedRef.current, profiles.length - 1) : Math.floor(profiles.length / 2)].id : null;
    setOptResult(null);
    const r = await run("optimize", () => api.optimize({ case_id: id, ...userProject(id), demand_id: demand, ...opts }));
    if (!r || !isCurrent(id)) return;
    setOptResult(r);
    setComparisons([r.comparison]); setSelected(0); setUsedPatch(r.best_proposal);
    setUsedProposal(`${r.best_proposal.name} (${r.feasible ? "plan del optimizador" : "mejor compromiso del optimizador"}, no aprobado)`);
    if (r.feasible) void persist(id, [r.comparison], r.best_proposal, { origin: "optimizador" });
  }, [run]);

  /** Agente de datos (Inkling + Croma): arma un paquete de evidencia pública con trazabilidad. */
  const gatherEvidence = useCallback(async () => {
    const id = caseRef.current;
    if (!id) return;
    const pr = userProject(id);
    const r = await run("gather", () => api.gatherEvidence(pr.project_id ? { project_id: pr.project_id } : { case_id: id }));
    if (r && isCurrent(id)) setPack(r);
  }, [run]);

  /** Aplica supuestos aceptados (con confirmación humana) y vuelve a simular; si el origen era demo, cambia al proyecto derivado. */
  const applyCalibration = useCallback(async (aceptadas: Accepted[]) => {
    const pid = projIdRef.current, id = caseRef.current;
    if (!id || aceptadas.length === 0) return false;
    const r = await run("calib", () => api.applyCalibration({ ...(pid ? { project_id: pid } : { case_id: id }), aceptadas, confirmed_by_human: true }));
    if (!r) return false;
    const list = await api.listProjects().catch(() => null);
    if (list) { setProjects(list); projectsRef.current = list; }
    setProjectDetail(r.project);
    if (r.created) {
      setNotice(`Creé el proyecto «${r.project.name}» con tus supuestos ajustados y cambié a él. Tu caso original no se modificó.`);
      resim.current = true; projIdRef.current = r.project.id;
      setProjectId(r.project.id); setCaseId(r.project.base_case_id);
    } else {
      const eff = await api.getEffectiveCase(r.project.id).catch(() => null);
      if (eff && isCurrent(id)) {
        detailRef.current = { id, p: Promise.resolve(eff) };
        setDetail(eff);
        setEvidence(eff.evidence);
      }
      setNotice("Supuestos aplicados. Volví a simular con ellos.");
      await simulate(usedPatchRef.current, id, { fromHistory: true });
    }
    return true;
  }, [run]);

  const loadCroma = useCallback(async (id = caseId) => {
    if (!id) return;
    const r = await run("croma", () => api.croma(id));
    if (r && isCurrent(id)) setEvidence((previous) => [...new Map([...previous, ...r].map((item) => [item.id, item])).values()]);
  }, [caseId, run]);

  const computeVpn = useCallback(async (req: DelayVpnRequest | null = vpnReq) => {
    if (!req) return;
    const id = caseRef.current;
    const r = await run("vpn", () => api.vpn(req));
    if (r && id && isCurrent(id)) { setVpn(r); setVpnUsedReq(req); }
  }, [vpnReq, run]);

  const requestDraft = useCallback(async (prompt: string, pdf: File | null) => {
    if (!caseId) return;
    setDraft(null); setPipeline(null); setConfirmed(false);
    const id = caseId;
    const d = await run("draft", () => api.draftProposal(id, prompt, pdf));
    if (d && isCurrent(id)) { setDraft(d.draft); setPipeline(d.pipeline ?? null); }
  }, [caseId, run]);

  const simulateConfirmedDraft = useCallback(async () => {
    if (!draft || !confirmed) return;
    await simulate({ ...draft, confirmed_by_human: true }, caseId, { origin: "ia" });
  }, [draft, confirmed, simulate]);

  const refreshProjects = useCallback(() => { api.listProjects().then(setProjects).catch(() => undefined); }, []);

  /** El selector da un case_id (demos) o un id de proyecto; sin API de proyectos es siempre un case_id. */
  const selectEntry = useCallback((value: string) => {
    const p = projects?.find((x) => x.id === value) ?? projects?.find((x) => x.kind === "demo" && x.base_case_id === value);
    setProjectId(p?.id ?? null);
    setCaseId(p?.base_case_id ?? value);
  }, [projects]);

  /** Crea un proyecto propio (opcionalmente con notas del borrador leído con IA) y lo selecciona. */
  const createProject = useCallback(async (body: Parameters<typeof api.createProject>[0], notes: string) => {
    const p = await run("project", async () => {
      let d = await api.createProject(body);
      if (notes) d = await api.updateProject(d.id, { notes }).catch(() => d);
      return d;
    });
    if (!p) return false;
    const [list, ids] = await Promise.all([
      api.listProjects().catch(() => null),
      api.listCases().catch(() => null),
    ]);
    if (ids) setCaseIds(ids);
    if (list) { setProjects(list); projectsRef.current = list; }
    projIdRef.current = p.id;
    setProjectId(p.id); setCaseId(p.base_case_id);
    return true;
  }, [run]);

  /** Vuelve a simular una propuesta guardada en el historial del proyecto. */
  const reloadSaved = useCallback((sp: SavedProposal) => simulate(sp.patch, caseRef.current, { origin: sp.origin, fromHistory: true }), [simulate]);

  /** Pide a la IA ajustar la propuesta en uso; queda como borrador que una persona debe confirmar. */
  const requestRefine = useCallback(async (instruccion: string) => {
    const id = caseRef.current;
    if (!id) return;
    const base = usedPatch ?? (await detailRef.current?.p)?.default_proposal;
    if (!base) return;
    setDraft(null); setPipeline(null); setConfirmed(false);
    const d = await run("draft", () => api.refineProposal(id, base, instruccion));
    if (d && isCurrent(id)) { setDraft(d.draft); setPipeline(d.pipeline ?? null); }
  }, [usedPatch, run]);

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

  useEffect(() => {
    if (detail && resim.current && detail.id === caseId) { resim.current = false; void simulate(null, caseId, { fromHistory: true }); }
  }, [detail, caseId, simulate]);

  /** Contrato: integridad (misma demanda + balance) de TODAS las comparaciones vigentes. Sin `valid`, no hay veredicto ni exportación. */
  const integrity: ComparisonIntegrity = useMemo(() => assessAll(comparisons), [comparisons]);

  return {
    integrity, entryNotFound, clearEntryNotFound: () => setEntryNotFound(null),
    notice, clearNotice: () => setNotice(null), applyCalibration,
    caseIds, caseId, setCaseId, projects, projectId, projectDetail, selectEntry, createProject, reloadSaved, requestRefine, refreshProjects, detail, comparisons, selected, setSelected, usedProposal, evidence,
    vpnReq, setVpnReq, vpn, vpnUsedReq, usedPatch, layers, ctxVisible, setCtxVisible, draft, pipeline, confirmed, setConfirmed, busy,
    error: err?.message ?? null, clearError: () => setErr(null),
    optResult, optimize, pack, gatherEvidence,
    simulate, loadCroma, computeVpn, requestDraft, simulateConfirmedDraft, presetQuick, presetCase2, presetDemo,
  };
}
export type AppState = ReturnType<typeof useAppState>;
