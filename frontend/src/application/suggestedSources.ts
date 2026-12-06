/** Documentos oficiales sugeridos: solo URL verificadas (200 + PDF) de dominios que el backend permite (docs/planes/fuentes-actas.md, 2026-12-05). */
import type { PublicProjectHit } from "../domain/types";

export interface SuggestedSource extends Pick<PublicProjectHit,
  "title" | "organismo" | "url" | "doc_category" | "is_specific_work" | "simulability" | "why_category"
> {
  note: string;
}
export const SUGGESTED_SOURCES: SuggestedSource[] = [
  { title: "Bases de licitación R43", organismo: "MOP Concesiones", note: "licitación de obra", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-R43.pdf",
    doc_category: "bases_licitacion", is_specific_work: true, simulability: "parcial",
    why_category: "Bases de la concesión vial Ruta 43.",
  },
  { title: "Bases de licitación, parte 3 (3°AVAMB)", organismo: "MOP Concesiones", note: "licitación de obra", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-Parte-3-3%C2%B0AVAMB.pdf",
    doc_category: "bases_licitacion", is_specific_work: true, simulability: "parcial",
    why_category: "Bases de la licitación para ampliar pistas en Américo Vespucio.",
  },
  { title: "Bases de licitación, parte 4 (CPT)", organismo: "MOP Concesiones", note: "licitación de obra", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/02/CPT-Bases-de-Licitacion-Parte-4.pdf",
    doc_category: "bases_licitacion", is_specific_work: true, simulability: "parcial",
    why_category: "Bases de la licitación de la concesión Puente Industrial.",
  },
  { title: "Manual de seguridad vial Autopista Central, anexo 5", organismo: "MOP Concesiones", note: "seguridad vial", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Anexo-N%C2%B05-Manual-de-Seguridad-Vial-de-Autopista-Central-RSO.pdf",
    doc_category: "normativa_manual", is_specific_work: false, simulability: "solo_referencia",
    why_category: "Manual técnico de seguridad vial para la autopista.",
  },
  { title: "Publicación Diario Oficial Ruta G-21 (2019)", organismo: "MOP Concesiones", note: "Diario Oficial", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Publicacion-DO-02-04-2019-RutaG21.pdf",
    doc_category: "obra_proyecto", is_specific_work: true, simulability: "parcial",
    why_category: "Publicación oficial del proyecto vial Ruta G-21.",
  },
  { title: "Califica ambientalmente el proyecto (2025-11)", organismo: "SEA", note: "proyecto no confirmado", url: "https://firma.sea.gob.cl/publicaciones/2025/11/05/1762356102_2166794882",
    doc_category: "estudio_impacto", is_specific_work: null, simulability: null,
    why_category: "Resolución ambiental. Falta comprobar si incluye medidas viales.",
  },
  { title: "Resoluciones sobre Manual de Carreteras (2026-06)", organismo: "Diario Oficial", note: "normativa", url: "https://www.diariooficial.interior.gob.cl/publicaciones/2026/06/11/44472/01/2819236.pdf",
    doc_category: "normativa_manual", is_specific_work: false, simulability: "solo_referencia",
    why_category: "Resoluciones sobre el marco técnico general del Manual de Carreteras.",
  },
];
