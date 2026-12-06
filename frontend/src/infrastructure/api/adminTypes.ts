/** Contrato de /api/admin/* (ver docs/planes/sitemap-remus.md §3.2). Campos en español, iguales al backend. */
export interface AdminOverview {
  kpis: { proyectos: number; demos: number; corridas: number; propuestas: number; zonas: number; paquetes_evidencia: number; llamadas_croma_24h: number; documentos: number };
  osm: { disponible: boolean; fecha_datos: string | null };
  storage_total_bytes: number;
}
export type RebuildState = "inactivo" | "en_curso" | "ok" | "error";
export interface AdminOsm {
  disponible: boolean; ruta: string; tamano_bytes: number;
  meta: { source?: string; data_timestamp?: string; built_at?: string; counts?: Record<string, number>; bounds?: { minlat: number; maxlat: number; minlon: number; maxlon: number } } | null;
  extracto: { existe: boolean; ruta: string; tamano_bytes: number };
  osmium_instalado: boolean;
  reconstruccion: { estado: RebuildState; inicio: string | null; fin: string | null; mensaje: string | null };
}
export interface AdminData {
  zonas: { id: string; nombre: string; fecha: string | null; vencida: boolean; bytes: number }[];
  croma: { endpoint: string; entradas: number; bytes: number }[];
  evidencia: { id: string; proyecto: string | null; fecha: string | null; items: number; bytes: number }[];
  documentos: { archivos: number; bytes: number };
}
export type PurgeKind = "zonas_vencidas" | "zonas" | "croma" | "evidencia";
export interface PurgeResult { borrados: number; bytes: number }
export interface AdminQuotas {
  ia: { por_minuto: number };
  croma_plan: "pagado" | "gratis";
  /** Último saldo que Croma informó en los headers X-RateLimit-*; null si aún no hubo consultas en vivo. */
  creditos: { limite: number; restantes: number; reinicio: string | null; visto: number } | null;
  croma: { endpoint: string; hora: number; dia: number; tope_hora: number | null; tope_dia: number | null }[];
}
export interface AdminTechnical {
  plantillas: { id: string; name: string; description: string; base_case_id: string }[];
  casos: { id: string; nombre: string; supuestos: { clave: string; valor: unknown; unidad?: string | null; estado?: string | null; fuente?: string | null }[] }[];
  config: Record<string, string | number | boolean>;
}
export interface AdminMemory {
  proyectos: { id: string; nombre: string; tipo: string | null; creado: string | null; actualizado: string | null; corridas: number; propuestas: number; supuestos_ajustados: number; bytes: number }[];
}
export interface AdminStorage {
  carpetas: { nombre: string; ruta: string; bytes: number; archivos: number }[];
  disco: { total: number; libre: number };
}
