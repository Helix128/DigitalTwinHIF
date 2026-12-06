import { useEffect, useState } from "react";
import { Link, navigate, useRoute } from "../../application/router";
import { api } from "../../infrastructure/api/client";
import type { ProjectSummary } from "../../domain/types";
import { AppShell } from "../shell/AppShell";
import { NewProjectDialog } from "../workspace/NewProjectDialog";

const fmtDate = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" }); };
const open = (id: string) => `/mesa?p=${encodeURIComponent(id)}`;

export function ProjectsPage() {
  const { query } = useRoute();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [dialog, setDialog] = useState(() => query.get("nuevo") === "1");

  useEffect(() => { api.listProjects().then(setProjects).catch(() => setError(true)); }, []);

  const demos = (projects ?? []).filter((p) => p.kind === "demo");
  const mine = (projects ?? []).filter((p) => p.kind === "user");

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
          <p role="alert" className="mt-4 rounded border border-negative/40 bg-negative-soft px-3 py-2 text-sm text-ink">No pudimos conectar con Remus. Revisa que el servidor esté encendido y vuelve a intentarlo.</p>
        )}
        {!projects && !error && <p className="mt-6 text-ink-muted">Cargando proyectos…</p>}

        {projects && (
          <>
            <section className="mt-8" aria-labelledby="demos">
              <h2 id="demos" className="text-lg font-semibold text-ink">Demos</h2>
              <p className="mt-1 text-sm text-ink-muted">Zonas listas para explorar. No se modifican.</p>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {demos.map((p) => (
                  <li key={p.id} className="flex flex-col rounded border border-line bg-surface-elevated p-4">
                    <h3 className="font-semibold text-ink">{p.name}</h3>
                    {p.description && <p className="mt-1 line-clamp-3 text-sm text-ink-muted">{p.description}</p>}
                    <Link to={open(p.base_case_id)} className="btn btn-secondary btn-sm mt-3 self-start">Abrir</Link>
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-10" aria-labelledby="mios">
              <h2 id="mios" className="text-lg font-semibold text-ink">Tus proyectos</h2>
              {mine.length === 0 ? (
                <div className="mt-3 rounded border border-dashed border-border-strong bg-surface-elevated p-6">
                  <p className="text-ink">Aún no tienes proyectos propios.</p>
                  <p className="mt-1 text-sm text-ink-muted">Crea uno marcando tu zona en el mapa y prueba un cambio allí.</p>
                  <button type="button" className="btn btn-primary btn-sm mt-3" onClick={() => setDialog(true)}>Crear mi primer proyecto</button>
                </div>
              ) : (
                <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {mine.map((p) => (
                    <li key={p.id} className="flex flex-col rounded border border-line bg-surface-elevated p-4">
                      <h3 className="font-semibold text-ink">{p.name}</h3>
                      {p.description && <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{p.description}</p>}
                      <p className="mt-1 text-sm text-ink-muted">Actualizado {fmtDate(p.updated_at)} · {p.proposals_count} propuestas · {p.runs_count} pruebas</p>
                      <Link to={open(p.id)} className="btn btn-secondary btn-sm mt-3 self-start">Abrir</Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
      {dialog && projects && <NewProjectDialog projects={projects} busy={creating} onClose={() => { setDialog(false); if (query.get("nuevo")) navigate("/proyectos", { replace: true }); }} onCreate={create} />}
    </AppShell>
  );
}
