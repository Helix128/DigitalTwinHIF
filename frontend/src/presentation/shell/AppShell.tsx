import type { ReactNode } from "react";
import { Link, useRoute } from "../../application/router";
import { Mark } from "../ui/icons";

const LINKS = [
  { to: "/proyectos", label: "Proyectos", match: "/proyectos" },
  { to: "/mesa", label: "Mesa de trabajo", match: "/mesa" },
  { to: "/admin", label: "Administración", match: "/admin" },
];

/** Barra superior común para inicio, proyectos y administración. La mesa de trabajo tiene su propio encabezado. */
export function AppShell({ children }: { children: ReactNode }) {
  const { path } = useRoute();
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-surface-elevated">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
          <Link to="/" className="flex items-center gap-2 text-ink" aria-label="Remus, ir al inicio">
            <Mark />
            <span className="label flex items-baseline gap-1.5"><span className="text-[1.0625rem] font-semibold">Remus</span><span className="hidden text-2xs font-medium text-ink-subtle sm:inline">impulsado por Karp</span></span>
          </Link>
          <nav aria-label="Principal" className="ml-auto flex flex-wrap items-center gap-1">
            {LINKS.map((l) => {
              const active = path === l.match || path.startsWith(l.match + "/");
              return <Link key={l.to} to={l.to} aria-current={active ? "page" : undefined} className={`btn btn-sm ${active ? "btn-secondary font-semibold" : "btn-ghost"}`}>{l.label}</Link>;
            })}
          </nav>
        </div>
      </header>
      {children}
    </div>
  );
}
