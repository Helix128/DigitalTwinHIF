import { useId, useState } from "react";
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
  const exportAs = (fmt: "html" | "md") => {
    setOpen(false);
    if (!s.detail || !state.allowed) return;
    const now = new Date();
    const blocks = buildBriefBlocks({
      detail: s.detail, comparisons: s.comparisons, selected: s.selected, evidence: s.evidence,
      vpn: s.vpn, vpnUsedReq: s.vpnUsedReq, usedProposal: s.usedProposal, usedPatch: s.usedPatch, generatedAt: now, layers: s.layers,
    });
    const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const base = `informe_${s.detail.id}_${stamp}`;
    if (fmt === "html") download(briefToHtml(blocks, `Informe de la simulación · ${s.detail.name}`), `${base}.html`, "text/html");
    else download(briefToMarkdown(blocks), `${base}.md`, "text/markdown");
  };
  return (
    <div className="relative" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button type="button" className="btn btn-secondary" disabled={!state.allowed} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined} aria-describedby={state.allowed ? undefined : reasonId} onClick={() => setOpen((v) => !v)}>
        <IconDownload />Exportar informe
      </button>
      {!state.allowed && <span id={reasonId} role="note" className="mt-1 block max-w-xs text-xs text-ink-muted">{state.reason}</span>}
      {open && state.allowed && (
        <div id={menuId} role="menu" aria-label="Formato del informe" className="absolute right-0 z-40 mt-1 min-w-56 rounded-panel border border-line bg-surface-elevated p-1 shadow-lg">
          <button type="button" role="menuitem" className="btn btn-ghost w-full justify-start" onClick={() => exportAs("html")}>Informe imprimible (HTML)</button>
          <button type="button" role="menuitem" className="btn btn-ghost w-full justify-start" onClick={() => exportAs("md")}>Texto con formato (Markdown)</button>
          <p className="px-2 py-1 text-xs text-ink-muted">Incluye solo datos de esta sesión; lo no consultado se declara como brecha.</p>
        </div>
      )}
    </div>
  );
}
