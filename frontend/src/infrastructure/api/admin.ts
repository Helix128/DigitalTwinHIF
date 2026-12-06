import { ApiError, request } from "./client";
import type { AdminData, AdminMemory, AdminOsm, AdminOverview, AdminQuotas, AdminStorage, AdminTechnical, PurgeKind, PurgeResult } from "./adminTypes";

const KEY = "remus.adminToken";
export const MSG_DISABLED = "La administración está desactivada. Define ADMIN_TOKEN en el archivo .env del servidor y reinícialo.";
export const MSG_BAD_TOKEN = "Token incorrecto";

export const adminToken = {
  get: () => { try { return sessionStorage.getItem(KEY); } catch { return null; } },
  set: (t: string) => { try { sessionStorage.setItem(KEY, t); } catch { /* sin almacenamiento */ } },
  clear: () => { try { sessionStorage.removeItem(KEY); } catch { /* sin almacenamiento */ } },
};

async function call<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const t = token ?? adminToken.get() ?? "";
  try {
    return await request<T>(`/api/admin${path}`, { ...init, headers: { ...(init.headers ?? {}), "X-Admin-Token": t } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { adminToken.clear(); throw new ApiError(401, MSG_BAD_TOKEN); }
    if (e instanceof ApiError && e.status === 503) throw new ApiError(503, MSG_DISABLED);
    throw e;
  }
}

export const adminApi = {
  check: (token?: string) => call<{ ok: boolean }>("/check", {}, token),
  overview: () => call<AdminOverview>("/overview"),
  osm: () => call<AdminOsm>("/osm"),
  rebuildOsm: () => call<{ estado: string }>("/osm/rebuild", { method: "POST" }),
  data: () => call<AdminData>("/data"),
  purge: (kind: PurgeKind) => call<PurgeResult>(`/data/${kind}`, { method: "DELETE" }),
  quotas: () => call<AdminQuotas>("/quotas"),
  technical: () => call<AdminTechnical>("/technical"),
  memory: () => call<AdminMemory>("/memory"),
  storage: () => call<AdminStorage>("/storage"),
};
