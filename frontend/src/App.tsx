import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { classifyProjectLoadError, PROJECT_LOAD_COPY, type ProjectLoadFailure } from "./application/projectLoad";
import { Link, navigate, useRoute } from "./application/router";
import { api } from "./infrastructure/api/client";
import { LandingPage } from "./presentation/landing/LandingPage";
import { AdminRedirect } from "./presentation/shell/AdminRedirect";
import { AppShell } from "./presentation/shell/AppShell";

const ProjectsPage = lazy(() => import("./presentation/user/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const Workspace = lazy(() => import("./presentation/workspace/Workspace").then((m) => ({ default: m.Workspace })));
const AdminPage = lazy(() => import("./presentation/admin/AdminPage").then((m) => ({ default: m.AdminPage })));

function RouteLoading({ label }: { label: string }) {
  return <main role="status" className="p-6 text-body text-ink-muted">{label}</main>;
}

function ProjectLoadProblem({ failure, onRetry }: { failure: ProjectLoadFailure; onRetry: () => void }) {
  const copy = PROJECT_LOAD_COPY[failure];
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, [failure]);
  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-16">
      <main id="contenido" role="alert" className="max-w-xl">
        <h1 ref={title} tabIndex={-1} className="text-title text-ink outline-none">{copy.title}</h1>
        <p className="mt-2 text-body text-ink-muted">{copy.body}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {failure === "connection"
            ? <><button type="button" className="btn btn-primary" onClick={onRetry}>{copy.primary}</button><Link to="/proyectos" className="btn btn-secondary">Ir a mis proyectos</Link></>
            : <Link to="/proyectos" className="btn btn-primary">{copy.primary}</Link>}
        </div>
      </main>
      </div>
    </AppShell>
  );
}

function SelectedWorkspace() {
  const { query } = useRoute();
  const id = query.get("p");
  const [validatedId, setValidatedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<ProjectLoadFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setValidatedId(null);
    setFailure(null);
    if (!id) {
      navigate("/proyectos", { replace: true }); // sin id no hay error: se elige uno
      return () => { active = false; };
    }
    api.getProject(id).then(() => {
      if (active) setValidatedId(id);
    }).catch((e) => {
      if (active) setFailure(classifyProjectLoadError(e));
    });
    return () => { active = false; };
  }, [id, attempt]);

  if (failure) return <ProjectLoadProblem failure={failure} onRetry={() => setAttempt((n) => n + 1)} />;
  if (validatedId !== id) return <p role="status" className="p-6 text-body text-ink-muted">Verificando proyecto…</p>;
  return <Workspace />;
}

export function App() {
  const { path } = useRoute();
  if (path === "/") return <LandingPage />;
  if (path === "/proyectos") return <Suspense fallback={<RouteLoading label="Cargando proyectos…" />}><ProjectsPage /></Suspense>;
  if (path === "/mesa") return <Suspense fallback={<RouteLoading label="Cargando la mesa de trabajo…" />}><SelectedWorkspace /></Suspense>;
  if (path === "/admin") return <AdminRedirect />;
  if (path.startsWith("/admin/")) return <AppShell><Suspense fallback={<RouteLoading label="Cargando administración…" />}><AdminPage section={path.slice(7).split("/")[0]} /></Suspense></AppShell>;
  return (
    <AppShell>
      <div className="mx-auto max-w-6xl px-4 py-16">
      <main id="contenido" className="max-w-xl">
        <h1 className="text-2xl font-semibold text-ink">Página no encontrada</h1>
        <p className="mt-2 text-ink-muted">No encontramos esta dirección. Puedes volver a tus proyectos.</p>
        <Link to="/proyectos" className="btn btn-primary mt-5 inline-flex">Ir a mis proyectos</Link>
      </main>
      </div>
    </AppShell>
  );
}
