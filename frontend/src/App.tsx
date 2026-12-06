import { lazy, Suspense, useEffect, useState } from "react";
import { Link, navigate, useRoute } from "./application/router";
import { api } from "./infrastructure/api/client";
import { LandingPage } from "./presentation/landing/LandingPage";
import { AdminRedirect } from "./presentation/shell/AdminRedirect";
import { AppShell } from "./presentation/shell/AppShell";

const ProjectsPage = lazy(() => import("./presentation/user/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const Workspace = lazy(() => import("./presentation/workspace/Workspace").then((m) => ({ default: m.Workspace })));
const AdminPage = lazy(() => import("./presentation/admin/AdminPage").then((m) => ({ default: m.AdminPage })));

function RouteLoading({ label }: { label: string }) {
  return <main role="status" className="p-6 text-sm text-ink-muted">{label}</main>;
}

function SelectedWorkspace() {
  const { query } = useRoute();
  const id = query.get("p");
  const [validatedId, setValidatedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setValidatedId(null);
    if (!id) {
      navigate("/proyectos", { replace: true });
      return () => { active = false; };
    }
    api.getProject(id).then(() => {
      if (active) setValidatedId(id);
    }).catch(() => {
      if (active) navigate("/proyectos", { replace: true });
    });
    return () => { active = false; };
  }, [id]);

  if (validatedId !== id) return <p role="status" className="p-6 text-sm text-ink-muted">Verificando proyecto…</p>;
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
      <main id="contenido" className="mx-auto max-w-xl px-4 py-16">
        <h1 className="text-2xl font-semibold text-ink">Página no encontrada</h1>
        <p className="mt-2 text-ink-muted">No encontramos esta dirección. Puedes volver a tus proyectos.</p>
        <Link to="/proyectos" className="btn btn-primary mt-5 inline-flex">Ir a mis proyectos</Link>
      </main>
    </AppShell>
  );
}
