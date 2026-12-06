/** Contrato de `POST /api/ai/decision-brief`: resumen de decisión sobre la respuesta de `/options/evaluate`. */
export interface DecisionBriefPipeline { text_model: string | null; ocr_model: null; intentos: number }

export interface DecisionBrief {
  titular: string;
  resumen: string;
  opcion_id: string | null;
  compromisos: string[];
  que_falta: string[];
  que_hacer: string;
  advertencias: string[];
  hechos: Record<string, unknown>;
  source: "inkling" | "mistral" | "plantilla";
  validated: boolean;
  pipeline: DecisionBriefPipeline;
}
