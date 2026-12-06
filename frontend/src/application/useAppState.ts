import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { assessAll, type ComparisonIntegrity } from "../domain/comparisonIntegrity";
import { shortLoad } from "./labels";
import { useApi } from "./ApiContext";
import type { Accepted } from "./ports";
import { createOperationGuard, createKeyTracker, canPersist, dispatchGuarded, shouldPersistComparisons, type OpTarget, type OpToken } from "./operationGuard";
import { resolveEntry } from "./entry";
import { replaceEntryParam } from "./router";
import { buildDecisionRequest } from "./developerDecision";
import { allLayers, buildRedCoverageLayer, CONTEXT_LAYER_KEYS, normalizeLayer, pickLayerName, type ContextLayerKey, type ContextLayers } from "./contextLayers";
import type {
  CaseDetail, ComparisonResult, DelayVpnRequest, DelayVpnResponse, DeveloperDecision, DeveloperDecisionRequest, DraftPipeline, EvidencePack, EvidenceRecord, OptimizeOptions, OptimizeResult, ProjectDetail, ProjectSummary, ProposalPatch, SavedProposal,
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
  const api = useApi();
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
  /** Contrato: id pedido en la URL que no existe (ni proyecto ni caso). No se carga ningún caso: la UI debe avisar y ofrecer elegir (`selectEntry`). */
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
  /** Decisión del desarrollador (POST /api/developer/decision) y la petición con que se calculó. */
  const [decision, setDecision] = useState<DeveloperDecision | null>(null);
  const [decisionUsed, setDecisionUsed] = useState<DeveloperDecisionRequest | null>(null);
  /** Umbral de rediseño editable (% de pérdida, supuesto); null = el del backend. */
  const [redesignLossPct, setRedesignLossPct] = useState<number | null>(null);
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
  /** Destino vigente (caso, proyecto, época). Cada operación lo captura al despacharse y lo revalida antes de aplicar o persistir. */
  const targetRef = useRef<OpTarget | null>(null);
  const epochRef = useRef(0);
  const guardRef = useRef(createOperationGuard());
  const dispatchTarget = (id: string | null): OpTarget | null => {
    const t = targetRef.current;
    return t && id && t.caseId === id ? { ...t } : null;
  };
  /** Destino reservado de forma síncrona al elegir caso/proyecto: el efecto de carga lo reutiliza (misma época), así una operación lanzada antes del render no se pierde. */
  const retargetRef = useRef<string | null>(null);
  const retarget = (cid: string | null, pid: string | null) => {
    const t = targetRef.current;
    if (!cid || (t && t.caseId === cid && t.projectId === pid)) return;
    targetRef.current = { caseId: cid, projectId: pid, epoch: ++epochRef.current };
    retargetRef.current = `${cid}|${pid ?? ""}`;
  };
  const stillCurrentTarget = (t: OpTarget) => { const c = targetRef.current; return !!c && c.caseId === t.caseId && c.projectId === t.projectId && c.epoch === t.epoch; };
  const stillCurrent = (token: OpToken) => guardRef.current.isCurrent(token, targetRef.current);
  /** Ejecuta `fn` con guardia de destino; `stale` indica que la respuesta se descartó. */
  const guarded = <T,>(group: string, target: OpTarget, fn: () => Promise<T | undefined>) =>
    dispatchGuarded(guardRef.current, () => targetRef.current, group, target, fn);
  const cromaOnLoad = useRef(false);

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

  const keysRef = useRef(createKeyTracker());
  /** busy baja solo al terminar la última operación en vuelo de la clave; un error solo se publica si nadie la reemplazó. */
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    const op = keysRef.current.begin(key);
    setBusy((b) => ({ ...b, [key]: true })); setErr((x) => (x?.key === key ? null : x));
    let value: T | undefined, failed: string | null = null;
    try { value = await fn(); } catch (e) { failed = msg(e); }
    const { idle, latest } = keysRef.current.end(op);
    if (failed !== null && latest) setErr({ key, message: failed });
    if (idle) setBusy((b) => ({ ...b, [key]: false }));
    return value;
  }, []);

  useEffect(() => {
    run("cases", async () => {
      const ids = await api.listCases();
      const plist = await api.listProjects().catch(() => null);
      setCaseIds(ids);
      setProjects(plist);
      const res = resolveEntry(initialRef.current, plist, ids);
      if (res.kind === "notFound") setEntryNotFound(res.wanted); // sin caso por defecto: la persona elige
      else if (res.kind !== "empty") { setCaseId(res.caseId); setProjectId(res.projectId); }
    });
  }, [run]);

  useEffect(() => {
    if (!caseId) return;
    const my = ++seq.current;
    caseRef.current = caseId;
    if (retargetRef.current === `${caseId}|${projectId ?? ""}` && targetRef.current?.caseId === caseId && targetRef.current.projectId === projectId) retargetRef.current = null;
    else targetRef.current = { caseId, projectId, epoch: ++epochRef.current };
    setDetail(null);
    setLayers(allLayers("loading"));
    loadLayers(caseId);
    setComparisons([]); setEvidence([]); setOptResult(null); setPack(null); setDraft(null); setPipeline(null); setConfirmed(false); setVpn(null); setVpnUsedReq(null); setDecision(null); setDecisionUsed(null); setRedesignLossPct(null); setUsedPatch(null); setUsedProposal("default_proposal");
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

  /** En un proyecto propio: guarda la propuesta probada y la corrida en el proyecto CAPTURADO al despachar (no relee el activo).
   *  Nunca guarda comparaciones inválidas. Si el proyecto aún no cargó, lo pide; si no se puede guardar, avisa en pantalla. */
  const persist = async (token: OpToken, target: OpTarget, defaultPatch: Promise<CaseDetail> | undefined, r: ComparisonResult[], proposal: ProposalPatch | null, meta: SimMeta) => {
    if (!shouldPersistComparisons(r)) return;
    const ok = (p: ProjectDetail | null) => canPersist(token, targetRef.current, guardRef.current, p);
    try {
      let proj = capturedProject(target);
      if (!proj && target.projectId) {
        const fetched = await api.getProject(target.projectId).catch(() => null);
        proj = fetched && fetched.id === target.projectId ? fetched : null;
        if (!proj) { if (stillCurrentTarget(target)) setNotice("No se guardó en el historial: el proyecto aún estaba cargando. Vuelve a simular para guardarlo."); return; }
      }
      if (!proj || !ok(proj)) return;
      const patch = proposal ?? (await defaultPatch)?.default_proposal;
      if (!patch || !ok(proj)) return;
      let latest: ProjectDetail | null = null;
      if (!meta.fromHistory) latest = await api.saveProposal(proj.id, patch.name, meta.origin ?? (proposal ? "manual" : "caso"), patch);
      if (!ok(proj)) return;
      const c = r[r.length > 1 ? 1 : 0];
      latest = await api.saveRun(proj.id, patch.id, {
        delta_delay_pct: c.delta_delay_pct, delta_delay_veh_min: c.delta_delay_veh_min, delta_completed_trips: c.delta_completed_trips,
        base_delay_veh_min: c.base.total_delay_veh_min, proposal_delay_veh_min: c.proposal.total_delay_veh_min,
      }, shortLoad(c.demand_label));
      if (ok(proj)) { setProjectDetail(latest); refreshProjects(); }
    } catch { /* el historial es accesorio */ }
  };
  /** Proyecto editable ya cargado para el destino capturado (null si aún no cargó o es otro). */
  const capturedProject = (t: OpTarget): ProjectDetail | null => {
    const p = projectRef.current;
    return p && p.id === t.projectId ? p : null;
  };

  /** En proyectos propios se envía siempre project_id: el backend simula con sus supuestos ajustados (el del destino capturado). */
  const userProject = (t: OpTarget): { project_id?: string } => {
    const pr = t.projectId ? projectsRef.current?.find((x) => x.id === t.projectId) : null;
    return pr && pr.kind === "user" && pr.base_case_id === t.caseId ? { project_id: pr.id } : {};
  };

  const simulate = useCallback(async (proposal: ProposalPatch | null = null, id = caseId, meta: SimMeta = {}) => {
    const target = dispatchTarget(id);
    if (!id) return;
    if (!target) { setErr({ key: "simulate", message: "Espera a que cargue el caso y vuelve a intentarlo." }); return; }
    const dp = detailRef.current?.id === id ? detailRef.current.p : undefined;
    const token = guardRef.current.begin("comparison", target);
    const r = await run("simulate", () =>
      api.compare({ case_id: id, ...userProject(target), demand_id: null, dt_s: 5, record_timeline: true, proposal }));
    if (!r || !stillCurrent(token)) return undefined;
    setOptResult(null);
    setComparisons(r); setSelected(r.length > 1 ? 1 : 0); setUsedPatch(proposal); setUsedProposal(proposal ? `${proposal.name} (confirmada por humano)` : "default_proposal");
    void persist(token, target, dp, r, proposal, meta);
    return r;
  }, [caseId, run]);

  /** Optimizador semafórico: carga la comparación del plan encontrado como cualquier simulación (estado + mapas). */
  const optimize = useCallback(async (opts: OptimizeOptions) => {
    const target = dispatchTarget(caseRef.current);
    if (!target || !target.caseId) { if (caseRef.current) setErr({ key: "optimize", message: "Espera a que cargue el caso y vuelve a intentarlo." }); return; }
    const id = target.caseId;
    const dp = detailRef.current?.id === id ? detailRef.current.p : undefined;
    const token = guardRef.current.begin("comparison", target);
    const profiles = dp ? (await dp.catch(() => null))?.demand_profiles ?? [] : [];
    if (!stillCurrent(token)) return;
    // Misma carga que se está mirando (el orden de comparaciones sigue al de perfiles); si no, la carga media.
    const demand = profiles.length ? profiles[profiles.length === comparisonsLen.current ? Math.min(selectedRef.current, profiles.length - 1) : Math.floor(profiles.length / 2)].id : null;
    setOptResult(null);
    const r = await run("optimize", () => api.optimize({ case_id: id, ...userProject(target), demand_id: demand, ...opts }));
    if (!r || !stillCurrent(token)) return;
    setOptResult(r);
    setComparisons([r.comparison]); setSelected(0); setUsedPatch(r.best_proposal);
    setUsedProposal(`${r.best_proposal.name} (${r.feasible ? "plan del optimizador" : "mejor compromiso del optimizador"}, no aprobado)`);
    if (r.feasible) void persist(token, target, dp, [r.comparison], r.best_proposal, { origin: "optimizador" });
  }, [run]);

  /** Agente de datos (Inkling + Croma): arma un paquete de evidencia pública con trazabilidad. */
  const gatherEvidence = useCallback(async () => {
    const target = dispatchTarget(caseRef.current);
    if (!target || !target.caseId) return;
    const id = target.caseId, pr = userProject(target);
    const o = await guarded("gather", target, () => run("gather", () => api.gatherEvidence(pr.project_id ? { project_id: pr.project_id } : { case_id: id })));
    if (o.value) setPack(o.value);
  }, [run]);

  /** Aplica supuestos aceptados (con confirmación humana) y vuelve a simular; si el origen era demo, cambia al proyecto derivado. */
  const applyCalibration = useCallback(async (aceptadas: Accepted[]) => {
    const target = dispatchTarget(caseRef.current);
    if (!target || !target.caseId || aceptadas.length === 0) return false;
    const id = target.caseId, pid = target.projectId;
    const o = await guarded("calib", target, () => run("calib", () => api.applyCalibration({ ...(pid ? { project_id: pid } : { case_id: id }), aceptadas, confirmed_by_human: true })));
    const r = o.value;
    const wasStale = () => setNotice("La calibración se aplicó al proyecto anterior (ya cambiaste de proyecto); el proyecto actual no se modificó.");
    if (!r) { if (o.stale) { refreshProjects(); wasStale(); } return false; }
    const list = await api.listProjects().catch(() => null);
    if (list) { setProjects(list); projectsRef.current = list; }
    if (o.stale || !stillCurrentTarget(target)) { wasStale(); return false; } // la persona cambió de proyecto: no se pisa el estado del actual
    setProjectDetail(r.project);
    if (r.created) {
      setNotice(`Creé el proyecto «${r.project.name}» con tus supuestos ajustados y cambié a él. Tu caso original no se modificó.`);
      resim.current = true; projIdRef.current = r.project.id;
      setProjectId(r.project.id); setCaseId(r.project.base_case_id);
    } else {
      const eff = await api.getEffectiveCase(r.project.id).catch(() => null);
      if (eff && stillCurrentTarget(target)) {
        detailRef.current = { id, p: Promise.resolve(eff) };
        setDetail(eff);
        setEvidence(eff.evidence);
      }
      setNotice("Supuestos aplicados. Volví a simular con ellos.");
      await simulate(usedPatchRef.current, id, { fromHistory: true });
    }
    return true;
  }, [run]);

  /** Quita un ajuste ya aplicado (el parámetro vuelve al valor del caso base) y vuelve a simular con la misma demanda. */
  const removeAdjustment = useCallback(async (parametro: string) => {
    const target = dispatchTarget(caseRef.current);
    if (!target || !target.caseId || !target.projectId) return false;
    const id = target.caseId, pid = target.projectId;
    const o = await guarded("calib", target, () => run("calib", () => api.removeAssumptionOverride(pid, parametro)));
    const r = o.value;
    const wasStale = () => setNotice("El ajuste se quitó del proyecto anterior (ya cambiaste de proyecto); el proyecto actual no se modificó.");
    if (!r) { if (o.stale) { refreshProjects(); wasStale(); } return false; }
    const list = await api.listProjects().catch(() => null);
    if (list) { setProjects(list); projectsRef.current = list; }
    if (o.stale || !stillCurrentTarget(target)) { wasStale(); return false; }
    setProjectDetail(r.project);
    const eff = await api.getEffectiveCase(r.project.id).catch(() => null);
    if (eff && stillCurrentTarget(target)) {
      detailRef.current = { id, p: Promise.resolve(eff) };
      setDetail(eff);
      setEvidence(eff.evidence);
    }
    setNotice("Ajuste quitado: el valor volvió al del caso base. Volví a simular con los mismos viajes.");
    await simulate(usedPatchRef.current, id, { fromHistory: true });
    return true;
  }, [run]);

  const loadCroma = useCallback(async (id = caseId) => {
    const target = dispatchTarget(id);
    if (!id || !target) return;
    const o = await guarded("croma", target, () => run("croma", () => api.croma(id)));
    if (o.value) setEvidence((previous) => [...new Map([...previous, ...o.value!].map((item) => [item.id, item])).values()]);
  }, [caseId, run]);

  const computeVpn = useCallback(async (req: DelayVpnRequest | null = vpnReq) => {
    if (!req) return;
    const target = targetRef.current;
    if (!target) return;
    const o = await guarded("vpn", { ...target }, () => run("vpn", () => api.vpn(req)));
    if (o.value) { setVpn(o.value); setVpnUsedReq(req); }
  }, [vpnReq, run]);

  const decisionRequest = (): DeveloperDecisionRequest | null =>
    caseId ? buildDecisionRequest({ caseId, vpnReq, comparisons, selected, redesignLossPct }) : null;
  const computeDecision = useCallback(async () => {
    const req = decisionRequest();
    const target = targetRef.current;
    if (!req || !target || !req.vpn) return;
    const o = await guarded("decision", { ...target }, () => run("decision", () => api.developerDecision(req)));
    if (o.value) { setDecision(o.value); setDecisionUsed(req); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, vpnReq, comparisons, selected, redesignLossPct, run]);

  const requestDraft = useCallback(async (prompt: string, pdf: File | null) => {
    const target = dispatchTarget(caseId);
    if (!caseId || !target) return;
    setDraft(null); setPipeline(null); setConfirmed(false);
    const id = caseId;
    const o = await guarded("draft", target, () => run("draft", () => api.draftProposal(id, prompt, pdf)));
    if (o.value) { setDraft(o.value.draft); setPipeline(o.value.pipeline ?? null); }
  }, [caseId, run]);

  const simulateConfirmedDraft = useCallback(async () => {
    if (!draft || !confirmed) return;
    await simulate({ ...draft, confirmed_by_human: true }, caseId, { origin: "ia" });
  }, [draft, confirmed, simulate]);

  const refreshProjects = useCallback(() => { api.listProjects().then(setProjects).catch(() => undefined); }, []);

  /** El selector da un case_id (demos) o un id de proyecto; sin API de proyectos es siempre un case_id. */
  const selectEntry = useCallback((value: string) => {
    const p = projects?.find((x) => x.id === value) ?? projects?.find((x) => x.kind === "demo" && x.base_case_id === value);
    setEntryNotFound(null);
    replaceEntryParam(value); // la URL deja de conservar un id inválido
    retarget(p?.base_case_id ?? value, p?.id ?? null);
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
    const target = dispatchTarget(caseRef.current);
    if (!target || !target.caseId) return;
    const id = target.caseId;
    const base = usedPatch ?? (await detailRef.current?.p)?.default_proposal;
    if (!base) return;
    setDraft(null); setPipeline(null); setConfirmed(false);
    const o = await guarded("draft", target, () => run("draft", () => api.refineProposal(id, base, instruccion)));
    if (o.value) { setDraft(o.value.draft); setPipeline(o.value.pipeline ?? null); }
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
  const presetCase2 = useCallback(() => {
    // Cambia de caso (y proyecto demo) y deja que el efecto simule y consulte Croma cuando el destino esté vigente.
    resim.current = true; cromaOnLoad.current = true;
    selectEntry("costanera_holanda_hospital");
  }, [selectEntry]);

  useEffect(() => {
    if (detail && resim.current && detail.id === caseId) {
      resim.current = false;
      void simulate(null, caseId, { fromHistory: true });
      if (cromaOnLoad.current) { cromaOnLoad.current = false; void loadCroma(caseId); }
    }
  }, [detail, caseId, simulate, loadCroma]);

  /** Contrato: integridad (misma demanda + balance) de TODAS las comparaciones vigentes. Sin `valid`, no hay veredicto ni exportación. */
  const integrity: ComparisonIntegrity = useMemo(() => assessAll(comparisons), [comparisons]);

  return {
    integrity, entryNotFound, clearEntryNotFound: () => { setEntryNotFound(null); replaceEntryParam(null); },
    notice, clearNotice: () => setNotice(null), applyCalibration, removeAdjustment,
    caseIds, caseId, setCaseId, projects, projectId, projectDetail, createProject, reloadSaved, requestRefine, refreshProjects, detail, comparisons, selected, setSelected, usedProposal, evidence,
    decision, decisionRequest, decisionUsed, computeDecision, redesignLossPct, setRedesignLossPct, decisionError: err?.key === "decision" ? err.message : null,
    vpnReq, setVpnReq, vpn, vpnUsedReq, usedPatch, layers, ctxVisible, setCtxVisible, draft, pipeline, confirmed, setConfirmed, busy,
    error: err?.message ?? null, clearError: () => setErr(null),
    optResult, optimize, pack, gatherEvidence,
    simulate, loadCroma, computeVpn, requestDraft, simulateConfirmedDraft, presetQuick, presetCase2, presetDemo,
  };
}
export type AppState = ReturnType<typeof useAppState>;
