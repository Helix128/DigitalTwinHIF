import type { DataStatus } from "../domain/types";
export const STATUS_STYLE: Record<DataStatus, string> = {
  observado: "bg-emerald-900/60 text-emerald-300 ring-emerald-700",
  publicado: "bg-sky-900/60 text-sky-300 ring-sky-700",
  estimado: "bg-amber-900/60 text-amber-300 ring-amber-700",
  supuesto: "bg-fuchsia-900/60 text-fuchsia-300 ring-fuchsia-700",
};
export const fmt = (n: number, d = 1) => n.toLocaleString("es-CL", { maximumFractionDigits: d, minimumFractionDigits: 0 });
