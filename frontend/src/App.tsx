import { Link, useRoute } from "./application/router";
import { LandingPage } from "./presentation/landing/LandingPage";
import { ProjectsPage } from "./presentation/user/ProjectsPage";
import { Workspace } from "./presentation/workspace/Workspace";
import { AdminPage } from "./presentation/admin/AdminPage";
import { AdminRedirect } from "./presentation/shell/AdminRedirect";
import { AppShell } from "./presentation/shell/AppShell";

export function App() {
  const { path } = useRoute();
  if (path === "/") return <LandingPage />;
  if (path === "/proyectos") return <ProjectsPage />;
  if (path === "/mesa") return <Workspace />;
  if (path === "/admin") return <AdminRedirect />;
  if (path.startsWith("/admin/")) return <AppShell><AdminPage section={path.slice(7).split("/")[0]} /></AppShell>;
  return (
    <AppShell>
      <div className="mx-auto max-w-xl px-4 py-16">
        <h1 className="text-2xl font-semibold text-ink">Página no encontrada</h1>
        <p className="mt-2 text-ink-muted">Esta dirección no existe en Remus.</p>
        <Link to="/" className="btn btn-primary mt-5 inline-flex">Volver al inicio</Link>
      </div>
    </AppShell>
  );
}
