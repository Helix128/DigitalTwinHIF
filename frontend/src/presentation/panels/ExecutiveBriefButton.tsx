import { useEffect, useId, useRef, useState } from "react";
import type { AppState } from "../../application/useAppState";
import { IconDownload } from "../ui/icons";
import { briefToHtml, briefToMarkdown, buildBriefBlocks, exportState } from "../../application/executiveBrief";

function download(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exporta el informe (HTML imprimible o Markdown) solo con el estado real de la sesión y una comparación íntegra. */
export function ExecutiveBriefButton({ s }: { s: AppState }) {
  const state = exportState(s.detail, s.comparisons);
  const [open, setOpen] = useState(false);
  const menuId = useId(), reasonId = useId();
  const rootRef = useRef<HTMLDivElement>(null), btnRef = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => { setOpen(false); if (refocus) btnRef.current?.focus(); };
  // Patrón disclosure: un clic fuera cierra sin robar el foco.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const exportAs = (fmt: "html" | "md") => {
    close(true);
    if (!s.detail || !state.allowed) return;
    const now = new Date();
    const blocks = buildBriefBlocks({
      detail: s.detail, comparisons: s.comparisons, selected: s.selected, evidence: s.evidence,
      vpn: s.vpn, decision: s.decision, vpnUsedReq: s.vpnUsedReq, usedProposal: s.usedProposal, usedPatch: s.usedPatch, generatedAt: now, layers: s.layers,
    });
    const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const base = `informe_${s.detail.id}_${stamp}`;
    if (fmt === "html") download(briefToHtml(blocks, `Informe de la simulación · ${s.detail.name}`), `${base}.html`, "text/html");
    else download(briefToMarkdown(blocks), `${base}.md`, "text/markdown");
  };
  const blocked = !state.allowed;
  return (
    <div ref={rootRef} className="relative flex w-full items-center gap-2 sm:w-auto" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(true); } }}>
      <button ref={btnRef} type="button" className={`btn btn-secondary ${blocked ? "opacity-60" : ""}`} aria-disabled={blocked ? "true" : undefined} aria-expanded={open && !blocked}
        aria-controls={open && !blocked ? menuId : undefined} aria-describedby={blocked ? reasonId : undefined}
        onClick={() => { if (blocked) return; setOpen((v) => !v); }}>
        <IconDownload />Exportar informe
      </button>
      {blocked && <span id={reasonId} role="note" className="max-w-[15rem] text-meta leading-tight text-ink-muted">{state.reason}</span>}
      {open && !blocked && (
        <div id={menuId} role="group" aria-label="Formato del informe" className="absolute right-0 top-full z-40 mt-1 min-w-56 rounded-panel border border-line bg-surface-elevated p-1 shadow-lg">
          <button type="button" className="btn btn-ghost w-full justify-start" onClick={() => exportAs("html")}>Informe imprimible (HTML)</button>
          <button type="button" className="btn btn-ghost w-full justify-start" onClick={() => exportAs("md")}>Texto con formato (Markdown)</button>
          <p className="px-2 py-1 text-meta text-ink-muted">Incluye solo datos de esta sesión; lo no consultado se declara como brecha.</p>
        </div>
      )}
    </div>
  );
}
