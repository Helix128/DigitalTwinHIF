import { useEffect, useMemo, useState } from "react";
import { activeIds, hasLever, sameSet, splitItems, toggle } from "../../application/variablesModel";
import type { VariablesPayload } from "../../domain/types";
import { api } from "../../infrastructure/api/client";
import { copy } from "../copy/workspace";
import { Button } from "../ui/Button";

const t = copy.ajustar.vars;

/** Qué variables del modelo se ven en «Ajustar». La IA elige entre las registradas; la persona puede cambiarlas. */
export function AdjustVariables({ projectId, editable, payload, onChange, disabled }: {
  projectId: string; editable: boolean; payload: VariablesPayload; onChange: (p: VariablesPayload) => void; disabled: boolean;
}) {
  const { usable, notSimulated } = useMemo(() => splitItems(payload.items), [payload.items]);
  const saved = useMemo(() => activeIds(payload.items), [payload.items]);
  const [draft, setDraft] = useState<string[]>(saved);
  const [busy, setBusy] = useState<"ai" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setDraft(saved), [saved]);

  const dirty = !sameSet(draft, saved);
  const ok = hasLever(payload.items, draft);
  const run = async (kind: "ai" | "save") => {
    setBusy(kind); setError(null); setNote(null);
    try {
      const r = kind === "ai" ? await api.selectVariables(projectId) : await api.setVariables(projectId, draft);
      onChange(r);
      if (kind === "ai" && r.pipeline?.source === "heuristica") setNote(t.fallback);
    } catch { setError(t.error); } finally { setBusy(null); }
  };
  const row = (i: (typeof usable)[number]) => (
    <li key={i.id} className="py-1">
      <label className="flex items-start gap-2 text-body">
        <input type="checkbox" className="mt-0.5" checked={draft.includes(i.id)} disabled={!editable || disabled || !!busy} onChange={() => setDraft((d) => toggle(d, i.id))} />
        <span className="min-w-0"><span className="block text-ink">{i.label}</span>
          {i.reason && <span className="block text-meta text-ink-subtle">{i.reason}{(i.citas ?? []).filter((c) => c.startsWith("url:https://")).map((c, k) => <a key={c} className="ml-1 underline" href={c.slice(4)} target="_blank" rel="noopener noreferrer">{t.source_link(k + 1)}</a>)}</span>}
          {i.role === "palanca" && <span className="block text-meta text-ink-subtle">{i.proposable ? t.proposable : t.assumptionOnly}</span>}</span>
      </label>
    </li>
  );
  const levers = usable.filter((i) => i.role === "palanca");
  const calib = usable.filter((i) => i.role === "calibracion");
  return (
    <details className="mb-3 rounded-control border border-line px-3 py-2">
      <summary className="cursor-pointer text-body font-semibold text-ink">{t.summary(saved.length, usable.length)}</summary>
      <p className="mt-1 text-meta text-ink-muted">{t.help}</p>
      {payload.selection && <p className="mt-1 text-meta text-ink-subtle">{t.source[payload.selection.source]}</p>}
      {levers.length > 0 && <><p className="label mt-2 text-body font-semibold text-ink">{t.lever}</p><ul className="divide-y divide-line">{levers.map(row)}</ul></>}
      {calib.length > 0 && <><p className="label mt-2 text-body font-semibold text-ink">{t.calib}</p><ul className="divide-y divide-line">{calib.map(row)}</ul></>}
      {notSimulated.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-meta text-ink-muted">{t.notSimulated} ({notSimulated.length})</summary>
          <p className="mt-1 text-meta text-ink-subtle">{t.notSimulatedHelp}</p>
          <ul className="mt-1 list-disc pl-5 text-meta text-ink-muted">{notSimulated.map((i) => <li key={i.id}>{i.label}</li>)}</ul>
        </details>
      )}
      {!editable ? <p className="mt-2 text-meta text-ink-subtle">{t.readOnly}</p> : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" busy={busy === "ai"} disabled={disabled || !!busy} onClick={() => void run("ai")}>{busy === "ai" ? t.asking : t.askAi}</Button>
          {dirty && <Button variant="primary" size="sm" busy={busy === "save"} disabled={disabled || !!busy || !ok} onClick={() => void run("save")}>{busy === "save" ? t.saving : t.save}</Button>}
          {dirty && !ok && <span className="text-meta text-ink-muted">{t.needLever}</span>}
        </div>
      )}
      {note && <p role="status" className="mt-1 text-meta text-ink-muted">{note}</p>}
      {error && <p role="alert" className="mt-1 text-meta text-negative">{error}</p>}
    </details>
  );
}
