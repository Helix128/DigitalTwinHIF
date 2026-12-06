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
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [busyProject, setBusyProject] = useState<string | null>(null);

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

  const startEdit = async (id: string) => {
    setBusyProject(id);
    setError(false);
    try {
      const project = await api.getProject(id);
      setEditName(project.name);
      setEditNotes(project.notes ?? "");
      setEditing(id);
    } catch { setError(true); }
    finally { setBusyProject(null); }
  };

  const saveEdit = async (id: string) => {
    setBusyProject(id);
    setError(false);
    try {
      await api.updateProject(id, { name: editName, notes: editNotes });
      setProjects(await api.listProjects());
      setEditing(null);
    } catch { setError(true); }
    finally { setBusyProject(null); }
  };

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`¿Eliminar «${name}» y su historial guardado? Esta acción no se puede deshacer.`)) return;
    setBusyProject(id);
    setError(false);
    try {
      await api.deleteProject(id);
      setProjects((items) => items?.filter((p) => p.id !== id) ?? []);
      if (editing === id) setEditing(null);
    } catch { setError(true); }
    finally { setBusyProject(null); }
  };

  return (
    <AppShell>
      <main id="contenido" className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink">Mis proyectos</h1>
            <p className="mt-1 text-body text-ink-muted">Compara propuestas de tránsito con el mismo conjunto de viajes.</p>
          </div>
          {projects && <button type="button" className="btn btn-primary ml-auto" onClick={() => setDialog(true)}>Nuevo proyecto</button>}
        </div>

        {error && (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-control border border-negative/40 bg-negative-soft px-3 py-2 text-body text-ink">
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
          studies.length === 0 ? (
            <section className="mt-6 rounded-panel border border-line bg-surface-elevated p-6" aria-labelledby="empty-projects-title">
              <h2 id="empty-projects-title" className="font-semibold text-ink">Aún no hay proyectos</h2>
              <p className="mt-1 max-w-prose text-body text-ink-muted">Crea un proyecto para comparar una intervención con su escenario base.</p>
              <button type="button" className="btn btn-primary mt-4" onClick={() => setDialog(true)}>Crear proyecto</button>
            </section>
          ) : <ul aria-label="Proyectos de estudio" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {studies.map((p) => (
              <li key={p.id} className="flex flex-col rounded-panel border border-line bg-surface-elevated p-4">
                <h2 className="font-semibold text-ink">{p.name}</h2>
                {p.description && <p className="mt-1 text-body text-ink-muted">{p.description}</p>}
                <p className="mt-1 text-body text-ink-muted">
                  {p.editable ? `Actualizado ${fmtDate(p.updated_at)} · ${p.proposals_count} propuestas · ${p.runs_count} pruebas` : "Estudio de referencia"}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  <Link to={open(p.id)} className="btn btn-secondary btn-sm">Abrir proyecto</Link>
                  {p.editable ? <>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busyProject === p.id} aria-busy={busyProject === p.id} onClick={() => void startEdit(p.id)}>{busyProject === p.id ? "Cargando…" : "Editar"}</button>
                    <button type="button" className="btn btn-secondary btn-sm text-negative" disabled={busyProject === p.id} onClick={() => void remove(p.id, p.name)}>Eliminar</button>
                  </> : <EditableStudyButton study={p} />}
                </div>
                {editing === p.id && <form className="mt-3 grid gap-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); void saveEdit(p.id); }}>
                  <label className="grid gap-1 text-body text-ink-muted">Nombre
                    <input className="input" required maxLength={160} value={editName} onChange={(e) => setEditName(e.target.value)} />
                  </label>
                  <label className="grid gap-1 text-body text-ink-muted">Notas
                    <textarea className="input min-h-20" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busyProject === p.id || !editName.trim()}>{busyProject === p.id ? "Guardando…" : "Guardar"}</button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busyProject === p.id} onClick={() => setEditing(null)}>Cancelar</button>
                  </div>
                </form>}
              </li>
            ))}
          </ul>
        )}
      </main>
      {dialog && projects && <NewProjectDialog projects={projects} busy={creating} onClose={() => { setDialog(false); if (query.get("nuevo")) navigate("/proyectos", { replace: true }); }} onCreate={create} />}
    </AppShell>
  );
}
