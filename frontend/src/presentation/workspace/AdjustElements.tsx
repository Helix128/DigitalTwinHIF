import { useEffect, useRef } from "react";
import { GLOSSARY } from "../../application/glossary";
import { dirtyCount, shortParamLabel, type AdjustElement } from "../../application/adjustModel";
import type { AssumptionSpec, CaseDetail } from "../../domain/types";
import { copy } from "../copy/workspace";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { HelpTip } from "../ui/HelpTip";

const n = (v: number) => v.toLocaleString("es-CL", { maximumFractionDigits: 2 });
const HELP: Record<string, { label: string; text: string }> = {
  offset_s: { label: "desfase", text: GLOSSARY.offset },
  green_s: { label: "verde efectivo", text: GLOSSARY.effectiveGreen },
  saturation_flow_vph: { label: "flujo de saturación", text: GLOSSARY.saturationFlow },
};
const helpFor = (p: string) => HELP[p.split(".").pop() ?? ""];

/** Editor de un parámetro: valor actual, rango y unidad, error y «Restablecer». */
function ParamField({ spec, detail, draft, error, onChange, onReset }: {
  spec: AssumptionSpec; detail: CaseDetail | null; draft: string | undefined; error?: string;
  onChange: (v: string) => void; onReset: () => void;
}) {
  const val = draft ?? String(spec.valor_actual);
  const dirty = draft !== undefined && draft.trim() !== "" && Number(draft.replace(",", ".")) !== spec.valor_actual;
  const h = helpFor(spec.parametro);
  return (
    <Field
      label={<>{shortParamLabel(spec, detail)}{h && <> <HelpTip label={h.label} text={h.text} /></>}</>}
      hint={`${copy.ajustar.current(n(spec.valor_actual))} · ${copy.ajustar.range(n(spec.limites[0]), n(spec.limites[1]), spec.unidad)}`}
      error={error}>
      {(a) => (
        <div className="flex items-center gap-2">
          <input {...a} data-param={spec.parametro} type="number" inputMode="decimal" min={spec.limites[0]} max={spec.limites[1]} step={spec.entero ? 1 : "any"}
            value={val} onChange={(e) => onChange(e.target.value)} className="field w-28 px-2 py-1 text-body" />
          <span className="text-meta text-ink-muted">{spec.unidad}</span>
          {dirty && <Button variant="ghost" size="sm" className="ml-auto" onClick={onReset}>{copy.ajustar.reset}</Button>}
        </div>
      )}
    </Field>
  );
}

/** Lista de elementos en el flujo del panel (sin scroll propio): al abrir uno se despliega su editor justo debajo. */
export function AdjustElements({ elements, detail, drafts, errors, openKey, onOpen, onDraft, onReset, codes, idPrefix }: {
  elements: AdjustElement[]; detail: CaseDetail | null; drafts: Record<string, string>; errors: Record<string, string>;
  openKey: string | null; onOpen: (el: AdjustElement | null) => void;
  onDraft: (parametro: string, v: string) => void; onReset: (parametro: string) => void;
  codes?: Map<string, string>; idPrefix: string;
}) {
  const openRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => { openRef.current?.scrollIntoView({ block: "nearest" }); }, [openKey]);
  return (
    <ul className="divide-y divide-line border-y border-line" aria-label={copy.ajustar.elementsLabel}>
      {elements.map((el) => {
        const open = el.key === openKey;
        const d = dirtyCount(el, drafts);
        const eid = `${idPrefix}-${el.key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
        return (
          <li key={el.key} ref={open ? openRef : undefined}>
            <button type="button" aria-expanded={open} aria-controls={open ? eid : undefined} onClick={() => onOpen(open ? null : el)}
              className="flex min-h-9 w-full items-center gap-2 rounded-control px-1 py-1.5 text-left text-body hover:bg-surface-hover">
              <span aria-hidden className={`shrink-0 text-ink-subtle transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] ${open ? "rotate-90" : ""}`}>▸</span>
              {el.linkId && codes?.get(el.linkId) && <span className="label shrink-0 font-semibold text-ink">{codes.get(el.linkId)}</span>}
              <span className={`min-w-0 flex-1 ${open ? "font-semibold text-ink" : "text-ink"}`}>{el.name}</span>
              {d > 0 && <span className="shrink-0 rounded-control bg-accent-soft px-1.5 text-micro text-ink">{copy.ajustar.pending(d)}</span>}
            </button>
            {open && (
              <div id={eid} className="space-y-3 pb-3 pl-5 pr-1 pt-1">
                {el.specs.map((s) => (
                  <ParamField key={s.parametro} spec={s} detail={detail} draft={drafts[s.parametro]} error={errors[s.parametro]}
                    onChange={(v) => onDraft(s.parametro, v)} onReset={() => onReset(s.parametro)} />
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
