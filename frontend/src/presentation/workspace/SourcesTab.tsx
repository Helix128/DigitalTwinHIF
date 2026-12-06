import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { useEffect, useState } from "react";
import type { EvidencePack, EvidenceRecord, PackTrace } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";
import { cleanSource, host } from "../../application/labels";

const STAGES = ["Buscando en fuentes oficiales…", "Leyendo documentos y normas…", "Armando el paquete con sus enlaces…"];

/** Herramienta del agente en palabras simples. */
function toolPhrase(t: PackTrace): string {
  const ep = String(t.args?.endpoint ?? "");
  if (t.tool === "croma_call") {
    if (ep.includes("stops")) return "Consultó paraderos de Red Movilidad";
    if (ep.includes("routes") || ep.includes("route/")) return "Consultó recorridos de Red Movilidad";
    if (ep.includes("departures")) return "Consultó frecuencias de un paradero";
    if (ep.includes("leychile")) return "Consultó normas en LeyChile";
    if (ep.includes("contraloria")) return "Consultó dictámenes de Contraloría";
    if (ep.includes("sii")) return "Consultó mapas del SII";
    if (ep.includes("web-search")) return "Buscó en sitios oficiales";
    if (ep.includes("extract")) return "Leyó una página oficial";
    return "Consultó una fuente pública chilena";
  }
  if (t.tool === "overpass_summary") return "Revisó calles y semáforos en OpenStreetMap";
  if (t.tool === "list_organismos") return "Buscó organismos públicos del tema";
  if (t.tool === "fetch_document") return "Descargó un documento oficial";
  if (t.tool === "read_document") return "Leyó un documento descargado";
  return "Usó una herramienta de consulta";
}

function Progress() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const a = window.setTimeout(() => setI(1), 15000), b = window.setTimeout(() => setI(2), 45000);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, []);
  return (
    <p className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />
      {STAGES[i]} <span className="text-ink-subtle">(puede tardar hasta un minuto y medio)</span></p>
  );
}

function PackView({ pack }: { pack: EvidencePack }) {
  return (
    <div className="mt-3 border-t border-line pt-3" aria-label="Evidencia reunida por Inkling">
      {pack.resumen && <p className="text-[0.8125rem] text-ink">{pack.resumen}</p>}
      <p className="mt-1 text-[0.75rem] text-ink-subtle">Reunida por Inkling el {pack.created_at.slice(0, 10)}. La IA solo localiza y resume antecedentes; no calcula cifras. Revisa cada enlace.</p>
      {pack.advertencias.length > 0 && <ul className="mt-1 list-disc pl-5 text-[0.8125rem] text-warning">{pack.advertencias.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      {pack.items.length > 0 ? (
        <ul aria-label="Antecedentes encontrados" className="mt-2 border-t border-line">
          {pack.items.map((it, i) => (
            <li key={`${it.url}-${i}`} className="border-b border-line py-2.5 text-[0.8125rem]">
              <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-ink">{it.titulo}</span><StatusBadge status={it.status} /></p>
              <p className="mt-0.5 text-ink-muted">{it.organismo}{it.fecha ? ` · ${it.fecha}` : ""}</p>
              {it.extracto && <p className="mt-0.5 text-ink-muted">{it.extracto}</p>}
              {it.url && <p className="mt-0.5"><a href={it.url} target="_blank" rel="noreferrer noopener" title={it.url}>{host(it.url)}</a></p>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-[0.8125rem] text-ink-subtle">La IA no encontró antecedentes citables esta vez.</p>}
      {pack.no_encontrado.length > 0 && (
        <div className="mt-2">
          <p className="label text-[0.8125rem] font-semibold text-ink">No encontrado</p>
          <ul className="list-disc pl-5 text-[0.8125rem] text-ink-muted">{pack.no_encontrado.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </div>
      )}
      {pack.traza.length > 0 && (
        <details className="mt-2 text-[0.8125rem]">
          <summary className="cursor-pointer font-semibold text-ink-muted">Qué consultó la IA ({pack.traza.length})</summary>
          <ul className="mt-1">
            {pack.traza.map((t, i) => (
              <li key={i} className="flex items-baseline gap-2 border-b border-line py-1 text-ink-muted">
                <span className="min-w-0 flex-1">{toolPhrase(t)}{!t.ok && <span className="text-negative"> (no funcionó)</span>}{t.resumen && <span className="block text-[0.75rem] text-ink-subtle">{t.resumen}</span>}</span>
                <span className="num text-[0.75rem] text-ink-subtle">{t.ms} ms</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-2 text-[0.75rem] text-ink-subtle">Siguiente paso: usa «Revisar supuestos con Inkling» en el panel Tarea; la revisión toma este paquete como contexto.</p>
    </div>
  );
}

/** Pestaña Fuentes públicas (Croma): recorridos, paraderos y normativa con fecha y enlace. */
export function SourcesTab(p: { records: EvidenceRecord[]; loading: boolean; onLoad: () => void; pack: EvidencePack | null; gathering: boolean; onGather: () => void }) {
  return (
    <div>
      <p className="text-[0.8125rem] text-ink-muted">Recorridos, paraderos y normativa publicados por fuentes oficiales chilenas, con fecha y enlace. No incluye aforos ni pérdidas contables. <HelpTip label="evidencia pública" text={GLOSSARY.evidence} /></p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={p.onGather} disabled={p.gathering} aria-busy={p.gathering} className="btn btn-primary btn-sm">
          {p.gathering ? "Buscando…" : "Buscar evidencia con Inkling"}
        </button>
        <button type="button" onClick={p.onLoad} disabled={p.loading} aria-busy={p.loading} className="btn btn-secondary btn-sm">
          {p.loading ? "Consultando…" : "Consultar fuentes públicas"}
        </button>
      </div>
      <div aria-live="polite">{p.gathering && <Progress />}</div>
      {p.pack && <PackView pack={p.pack} />}
      {p.records.length > 0 ? (
        <ul aria-label="Registros de evidencia Croma" className="mt-3 border-t border-line">
          {p.records.map((r) => (
            <li key={r.id} className="border-b border-line py-2.5 text-[0.8125rem]">
              <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-ink">{r.metric}</span><StatusBadge status={r.status} />
                {r.cached && <span className="label rounded-full border border-line-strong px-1.5 text-2xs text-ink-muted">guardado en caché</span>}</p>
              <p className="mt-0.5 text-ink">{r.value} <span className="text-ink-subtle">{r.unit} · {r.period} · {r.geography}</span></p>
              <p className="mt-0.5 text-ink-muted" title={r.source_name}>{cleanSource(r.source_name)} · <a href={r.source_url} target="_blank" rel="noreferrer" title={r.source_url}>{host(r.source_url)}</a></p>
              <p className="mt-0.5 text-ink-subtle">Obtenido {r.fetched_at} vía {r.via}</p>
              {r.notes && <p className="mt-0.5 text-ink-muted">{r.notes}</p>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-[0.8125rem] text-ink-subtle">Aún no hay registros. El informe ejecutivo cita los que consultes.</p>}
    </div>
  );
}
