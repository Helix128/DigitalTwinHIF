import type { SVGProps } from "react";

/** Iconos dibujados a mano en un solo trazo (1.6 px, puntas redondeadas), como linework de plóter. */
type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({
  width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6,
  strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, focusable: false, ...p,
});

export const IconAlert = (p: P) => <svg {...base(p)}><path d="M12 3.5 21.5 20h-19z" /><path d="M12 10v4.5M12 17.4v.1" /></svg>;
export const IconHelp = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6M12 16.9v.1" /></svg>;
export const IconClose = (p: P) => <svg {...base(p)}><path d="m6 6 12 12M18 6 6 18" /></svg>;
export const IconChevron = (p: P) => <svg {...base(p)}><path d="m9 6 6 6-6 6" /></svg>;
export const IconInfo = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.6v.1" /></svg>;
export const IconCheck = (p: P) => <svg {...base(p)}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
export const IconDownload = (p: P) => <svg {...base(p)}><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></svg>;
export const IconPlay = (p: P) => <svg {...base(p)}><path d="M8 5.5v13l10-6.5z" /></svg>;
export const IconArrowDown = (p: P) => <svg {...base(p)}><path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" /></svg>;

/** Marca: vértice geodésico (triángulo de levantamiento con punto de estación). */
export const Mark = (p: P) => (
  <svg width={28} height={28} viewBox="0 0 32 32" fill="none" aria-hidden focusable={false} {...p}>
    <path d="M16 4 28 26H4z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M16 12v9M11.5 21h9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity=".55" />
    <circle cx="16" cy="18.5" r="2.4" fill="var(--accent)" />
  </svg>
);
export const IconCruce = (p: P) => <svg {...base(p)}><path d="M9 3v18M15 3v18M3 9h18M3 15h18" /></svg>;
export const IconAcceso = (p: P) => <svg {...base(p)}><path d="M4 20V9l8-5 8 5v11M9 20v-6h6v6" /></svg>;
export const IconCorredor = (p: P) => <svg {...base(p)}><path d="M8 3 5 21M16 3l3 18M12 5v2.5M12 11v2.5M12 17v2.5" /></svg>;
export const IconBarrio = (p: P) => <svg {...base(p)}><path d="M4 20V10h5v10M10 20V5h5v15M16 20v-8h4v8M3 20h18" /></svg>;
export const IconPanelLeft = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>;
export const IconPanelRight = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>;
export const IconMaximize = (p: P) => <svg {...base(p)}><path d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4" /></svg>;
export const IconColumns = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 4v16" /></svg>;
