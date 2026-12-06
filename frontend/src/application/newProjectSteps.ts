/** Validación pura por paso del asistente «Nuevo proyecto». */
export type StepCheck = { ok: boolean; reason: string | null };

export type StepInput = {
  step: string;
  docsCount: number;
  hasType: boolean;
  hasPoint: boolean;
  address: string;
  zoneReady: boolean;
  hasObjective: boolean;
};

export const ADDRESS_REQUIRED_REASON = "Falta la dirección para continuar.";

export function checkStep(i: StepInput): StepCheck {
  const ok: StepCheck = { ok: true, reason: null };
  const no = (reason: string): StepCheck => ({ ok: false, reason });
  switch (i.step) {
    case "docs": return i.docsCount > 0 ? ok : no("Agrega al menos un documento para continuar.");
    case "tipo": return i.hasType ? ok : no("Elige un tipo de proyecto para continuar.");
    case "ubicacion":
      if (!i.hasPoint) return no("Falta elegir un punto en el mapa para continuar.");
      if (i.address.trim().length === 0) return no(ADDRESS_REQUIRED_REASON);
      if (!i.zoneReady) return no("Espera a que la zona esté lista para continuar.");
      return ok;
    case "plan": return i.hasObjective ? ok : no("Escribe el objetivo del plan para continuar.");
    default: return ok;
  }
}
