import { useEffect, useState } from "react";
import { Link } from "../../application/router";
import { adminApi, adminToken } from "../../infrastructure/api/admin";
import { Sections, SECTION_IDS, type SectionId } from "./sections";

const TABS: { id: SectionId; label: string }[] = [
  { id: "resumen", label: "Resumen" }, { id: "indice", label: "Índice de calles" }, { id: "datos", label: "Datos y cachés" },
  { id: "cuotas", label: "Cuotas" }, { id: "tecnicos", label: "Valores técnicos" }, { id: "memoria", label: "Memoria" }, { id: "almacenamiento", label: "Almacenamiento" },
];

function TokenGate({ onOk, initialError }: { onOk: () => void; initialError: string | null }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true); setError(null);
    try { await adminApi.check(value.trim()); adminToken.set(value.trim()); setValue(""); onOk(); }
    catch (err) { setError((err as Error).message.replace(/^HTTP \d+: /, "")); }
    finally { setBusy(false); }
  };
  return (
    <main id="contenido" className="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center p-6 text-ink">
      <form onSubmit={submit} className="space-y-3 rounded-panel border border-line bg-surface-elevated p-5">
        <h1 className="text-title font-semibold">Administración</h1>
        <p className="text-body text-ink-muted">Zona para el operador del sistema. Ingresa el token definido en el servidor.</p>
        <label className="label block text-body" htmlFor="admin-token">Token de administración</label>
        <input id="admin-token" type="password" autoComplete="off" className="field w-full" value={value} onChange={(e) => setValue(e.target.value)} />
        {error && <p role="alert" className="text-body text-negative">{error}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !value.trim()} aria-busy={busy}>{busy ? "Verificando…" : "Entrar"}</button>
      </form>
    </main>
  );
}

export function AdminPage({ section }: { section: string }) {
  const [authed, setAuthed] = useState<boolean | null>(adminToken.get() ? null : false);
  const [gateError, setGateError] = useState<string | null>(null);
  const id: SectionId = (SECTION_IDS as readonly string[]).includes(section) ? (section as SectionId) : "resumen";

  useEffect(() => {
    if (authed !== null) return;
    adminApi.check().then(() => setAuthed(true)).catch((e: Error) => { setGateError(e.message.replace(/^HTTP \d+: /, "")); setAuthed(false); });
  }, [authed]);

  const lose = () => { adminToken.clear(); setGateError("Token incorrecto"); setAuthed(false); };

  if (authed === null) return <main id="contenido" className="p-6 text-body text-ink-muted">Verificando acceso…</main>;
  if (!authed) return <TokenGate initialError={gateError} onOk={() => { setGateError(null); setAuthed(true); }} />;

  return (
    <div className="flex min-h-full flex-col bg-surface text-ink md:flex-row">
      <nav aria-label="Secciones de administración" className="shrink-0 border-b border-line md:w-56 md:border-b-0 md:border-r">
        <ul className="flex gap-1 overflow-x-auto p-2 md:flex-col md:overflow-visible md:p-3">
          {TABS.map((t) => (
            <li key={t.id} className="shrink-0">
              <Link to={`/admin/${t.id}`} aria-current={t.id === id ? "page" : undefined}
                className={`block whitespace-nowrap rounded-control px-3 py-1.5 text-body ${t.id === id ? "bg-accent-soft font-semibold text-accent" : "text-ink-muted hover:bg-surface-hover hover:text-ink"}`}>
                {t.label}
              </Link>
            </li>
          ))}
          <li className="shrink-0 md:mt-3">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { adminToken.clear(); setGateError(null); setAuthed(false); }}>Salir</button>
          </li>
        </ul>
      </nav>
      <main id="contenido" className="min-w-0 flex-1 p-4 md:p-6"><Sections id={id} onAuthLost={lose} /></main>
    </div>
  );
}
