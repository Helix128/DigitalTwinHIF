import { elementToFeature, type OsmFeature } from "../../domain/osm";
import { createElementScanner } from "./elementScanner";

/** Error HTTP/lógico de Overpass; `retryable` guía el reintento con backoff y el cambio de endpoint. */
export class OverpassError extends Error {
  constructor(message: string, readonly status: number | null, readonly retryable: boolean) { super(message); this.name = "OverpassError"; }
}
export const isRetryableStatus = (s: number) => s === 429 || s === 502 || s === 503 || s === 504;

/**
 * Lee `response.body` en streaming (reader + TextDecoder stream) y emite una feature por elemento cerrado.
 * Falla (reintentable) si Overpass reporta «runtime error» (timeout/memoria) o si la respuesta se corta.
 */
export async function streamOverpassResponse(res: Pick<Response, "ok" | "status" | "body">, onFeature: (f: OsmFeature) => void, signal?: AbortSignal): Promise<number> {
  if (!res.ok) throw new OverpassError(`Overpass HTTP ${res.status}`, res.status, isRetryableStatus(res.status));
  if (!res.body) throw new OverpassError("Overpass sin cuerpo de respuesta", null, true);
  const reader = res.body.getReader();
  const dec = new TextDecoder("utf-8");
  const scan = createElementScanner((el) => { const f = elementToFeature(el); if (f) onFeature(f); });
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException("abortado", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      scan.push(dec.decode(value, { stream: true }));
    }
    scan.push(dec.decode());
  } finally { try { reader.releaseLock(); } catch { /* ya liberado */ } }
  const end = scan.end();
  if (end.remark && /runtime error|timed out|out of memory/i.test(end.remark)) throw new OverpassError(`Overpass: ${end.remark}`, null, true);
  if (!end.complete) throw new OverpassError("Respuesta de Overpass incompleta", null, true);
  return end.count;
}
