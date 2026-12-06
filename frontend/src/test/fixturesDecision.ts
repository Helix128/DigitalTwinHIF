import type { DeveloperDecision } from "../domain/types";

export const decisionFixture = (over: Partial<DeveloperDecision> = {}): DeveloperDecision => ({
  decision: "redisenar",
  titular: "El atraso erosiona el valor del proyecto.",
  razones: [{ texto: "Pérdida mediana del VPN sobre el umbral.", estatus: "supuesto" }],
  condicionantes: [{
    id: "c1", proyecto: "Costanera Center", autoridad: "SEA Región Metropolitana", resolucion: "RCA 123/2020", estado: "pendiente",
    pendiente: "Actualizar el estudio de impacto vial", fuente_url: "https://seia.sea.gob.cl/ficha/123",
  }],
  brechas: [{ texto: "Falta aforo UOCT en el acceso norte.", cambia_decision: true }, { texto: "Costos de obra sin cotizar.", cambia_decision: false }],
  umbrales: [{ nombre: "redesign_loss_pct", valor: 15, estatus: "supuesto" }],
  vpn: {
    currency: "MUSD", base_npv_musd: 100, delayed_npv_low_musd: 95, delayed_npv_mid_musd: 90, delayed_npv_high_musd: 80,
    delta_npv_low_musd: -5, delta_npv_mid_musd: -10, delta_npv_high_musd: -20, assumptions_summary: "Supuestos ilustrativos.", data_status: "supuesto",
  },
  ...over,
});
