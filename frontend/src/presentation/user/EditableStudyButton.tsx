import { useState } from "react";
import type { ProjectSummary } from "../../domain/types";
import { api } from "../../infrastructure/api/client";

export function EditableStudyButton({ study }: { study: ProjectSummary }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const copy = async () => {
    setBusy(true);
    setError(false);
    try {
      const project = await api.createProject({ from_id: study.id, name: `${study.name} · estudio editable` });
      window.location.assign(`/mesa?p=${encodeURIComponent(project.id)}`);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button type="button" className="btn btn-secondary btn-sm" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => { if (!busy) void copy(); }}>
        {busy ? "Creando copia…" : "Crear copia editable"}
      </button>
      {error && <p role="alert" className="text-body text-negative">No se pudo crear la copia. Intenta nuevamente.</p>}
    </div>
  );
}
