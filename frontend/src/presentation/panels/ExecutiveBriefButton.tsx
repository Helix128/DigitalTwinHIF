import type { AppState } from "../../application/useAppState";
import { IconDownload } from "../ui/icons";
import { briefToHtml, briefToMarkdown, buildBriefBlocks } from "../../application/executiveBrief";

function download(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exporta un Executive Brief (HTML imprimible o Markdown) solo con el estado real de la sesión. */
export function ExecutiveBriefButton({ s }: { s: AppState }) {
  const ready = !!s.detail && s.comparisons.length > 0;
  const exportAs = (fmt: "html" | "md") => {
    if (!s.detail) return;
    const now = new Date();
    const blocks = buildBriefBlocks({
      detail: s.detail, comparisons: s.comparisons, selected: s.selected, evidence: s.evidence,
      vpn: s.vpn, vpnUsedReq: s.vpnUsedReq, usedProposal: s.usedProposal, usedPatch: s.usedPatch, generatedAt: now, layers: s.layers,
    });
    const stamp = now.toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const base = `executive-brief_${s.detail.id}_${stamp}`;
    if (fmt === "html") download(briefToHtml(blocks, `Executive Brief · ${s.detail.name}`), `${base}.html`, "text/html");
    else download(briefToMarkdown(blocks), `${base}.md`, "text/markdown");
  };
  const hint = ready ? "Incluye solo datos de esta sesión (lo no consultado se declara como brecha)" : "Ejecuta una simulación primero";
  return (
    <div className="flex items-stretch" role="group" aria-label="Exportar Executive Brief">
      <button type="button" className="btn btn-secondary rounded-r-none" disabled={!ready} title={hint} onClick={() => exportAs("html")}>
        <IconDownload />Exportar Executive Brief
      </button>
      <button type="button" className="btn btn-secondary -ml-px rounded-l-none px-2.5 text-ink-muted" disabled={!ready} title={`${hint} · formato Markdown`} aria-label=".md" onClick={() => exportAs("md")}>
        .md
      </button>
    </div>
  );
}
