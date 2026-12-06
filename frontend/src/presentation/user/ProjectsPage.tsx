import { useEffect, useState } from "react";
import { Link, navigate, useRoute } from "../../application/router";
import { api } from "../../infrastructure/api/client";
import type { ProjectSummary } from "../../domain/types";
import { EditableStudyButton } from "./EditableStudyButton";
import { AppShell } from "../shell/AppShell";
import { LoadingBanner, SkeletonLines } from "../ui/Loading";
import { NewProjectDialog } from "../workspace/NewProjectDialog";

const fmtDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" }); };
const open = (id: string) => `/mesa?p=${encodeURIComponent(id)}`;

export function ProjectsPage() {
  const { query } = useRoute();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [dialog, setDialog] = useState(() => query.get("nuevo") === "1");

  const load = () => { setError(false); api.listProjects().then(setProjects).catch(() => setError(true)); };
  useEffect(load, []);

  const studies = (projects ?? []).filter((p) => p.kind !== "template");

  const create = async (body: Parameters<typeof api.createProject>[0], notes: string) => {
    setCreating(true);
    try {
      let d = await api.createProject(body);
      if (notes) d = await api.updateProject(d.id, { notes }).catch(() => d);
      navigate(open(d.id));
      return true;
    } catch { setError(true); return false; }
    finally { setCreating(false); }
  };

  return (
    <AppShell>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-ink">Mis proyectos</h1>
          {projects && <button type="button" className="btn btn-primary ml-auto" onClick={() => setDialog(true)}>Nuevo proyecto</button>}
        </div>

        {error && (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-negative/40 bg-negative-soft px-3 py-2 text-sm text-ink">
            <span className="min-w-0 flex-1">No pudimos conectar con Remus. Revisa que el servidor esté encendido y vuelve a intentarlo.</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={load}>Reintentar</button>
          </div>
        )}
        {!projects && !error && (
          <LoadingBanner className="mt-6" title="Cargando proyectos…" detail="Obteniendo estudios base y tus proyectos guardados.">
            <SkeletonLines lines={3} className="mt-3" />
          </LoadingBanner>
        )}

        {projects && (
          <ul aria-label="Proyectos de estudio" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {studies.map((p) => (
              <li key={p.id} className="flex flex-col rounded-panel border border-line bg-surface-elevated p-4">
                <h2 className="font-semibold text-ink">{p.name}</h2>
                {p.description && <p className="mt-1 text-sm text-ink-muted">{p.description}</p>}
                <p className="mt-1 text-sm text-ink-muted">
                  {p.editable ? `Actualizado ${fmtDate(p.updated_at)} · ${p.proposals_count} propuestas · ${p.runs_count} pruebas` : "Estudio de referencia"}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  <Link to={open(p.id)} className="btn btn-secondary btn-sm">Abrir proyecto</Link>
                  {!p.editable && <EditableStudyButton study={p} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
      {dialog && projects && <NewProjectDialog projects={projects} busy={creating} onClose={() => { setDialog(false); if (query.get("nuevo")) navigate("/proyectos", { replace: true }); }} onCreate={create} />}
    </AppShell>
  );
}
