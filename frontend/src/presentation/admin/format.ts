export function humanBytes(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString("es-CL", { maximumFractionDigits: i === 0 ? 0 : 1 })} ${u[i]}`;
}
export function fmtDate(s: string | null | undefined, time = false): string {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("es-CL", time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" });
}
export const num = (n: number) => n.toLocaleString("es-CL");
