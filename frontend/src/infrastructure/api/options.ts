import type { ComparableRef, NearbyCaseRef, OptionsEvaluateBody, OptionsEvaluation, ReferenceList } from "../../domain/options";
import { request } from "./client";

export type * from "../../domain/options";

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Cliente del optimizador multicriterio y de las referencias públicas (línea I). */
export const optionsApi = {
  evaluate: (body: OptionsEvaluateBody) => request<OptionsEvaluation>("/options/evaluate", post(body)),
  comparables: () => request<ReferenceList<ComparableRef>>("/references/comparables"),
  nearby: () => request<ReferenceList<NearbyCaseRef>>("/references/nearby"),
};
