/** Documentos oficiales sugeridos: solo URL verificadas (200 + PDF) de dominios que el backend permite (docs/planes/fuentes-actas.md, 2026-12-05). */
export interface SuggestedSource { title: string; organismo: string; url: string; note: string }
export const SUGGESTED_SOURCES: SuggestedSource[] = [
  { title: "Bases de licitación R43", organismo: "MOP Concesiones", note: "bases generales", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-R43.pdf" },
  { title: "Bases de licitación, parte 3 (3°AVAMB)", organismo: "MOP Concesiones", note: "bases generales", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-Parte-3-3%C2%B0AVAMB.pdf" },
  { title: "Bases de licitación, parte 4 (CPT)", organismo: "MOP Concesiones", note: "bases generales", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/02/CPT-Bases-de-Licitacion-Parte-4.pdf" },
  { title: "Manual de seguridad vial Autopista Central, anexo 5", organismo: "MOP Concesiones", note: "seguridad vial", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Anexo-N%C2%B05-Manual-de-Seguridad-Vial-de-Autopista-Central-RSO.pdf" },
  { title: "Publicación Diario Oficial Ruta G-21 (2019)", organismo: "MOP Concesiones", note: "Diario Oficial", url: "https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Publicacion-DO-02-04-2019-RutaG21.pdf" },
  { title: "Califica ambientalmente el proyecto (2025-11)", organismo: "SEA", note: "proyecto no confirmado", url: "https://firma.sea.gob.cl/publicaciones/2025/11/05/1762356102_2166794882" },
  { title: "Resoluciones sobre Manual de Carreteras (2026-06)", organismo: "Diario Oficial", note: "normativa", url: "https://www.diariooficial.interior.gob.cl/publicaciones/2026/06/11/44472/01/2819236.pdf" },
];
