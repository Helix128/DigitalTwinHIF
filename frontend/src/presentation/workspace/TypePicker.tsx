import { useEffect, useMemo, useRef, useState } from "react";
import { GROUPS, PROJECT_TYPES, filterTypes, norm, typeById, type BaseTipo, type ProjectType } from "../../application/projectTypes";
import type { IntentResult } from "../../domain/types";
import { ApiError, api } from "../../infrastructure/api/client";
import { IconAcceso, IconBarrio, IconCorredor, IconCruce } from "../ui/icons";

export interface Chosen { key: string; label: string; descripcion?: string; base: BaseTipo; catalogId: string | null }
const ICON = { cruce: IconCruce, acceso: IconAcceso, corredor: IconCorredor, barrio: IconBarrio };
const AI_MIN_CHARS = 12, AI_DELAY_MS = 900, AI_MAX_CALLS = 10;
const BASE_WORD: Record<BaseTipo, string> = { cruce: "un cruce", acceso: "un acceso", corredor: "un tramo de calle", barrio: "un sector" };
const aiMark = (s: IntentResult["source"]) => (s === "inkling" || s === "mistral" ? "Sugerido por IA" : "Sugerencia automática simple");

export const fromType = (p: ProjectType): Chosen => ({ key: p.id, label: p.label, descripcion: p.line, base: p.base, catalogId: p.id });

/** Elegir qué estudiar: filtro local instantáneo; la IA solo sugiere si el texto es largo y el catálogo no alcanza. */
export function TypePicker({ value, onChange, compact = false }: { value: Chosen | null; onChange: (c: Chosen) => void; compact?: boolean }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [ai, setAi] = useState<{ status: "idle" | "loading" | "done" | "error"; res?: IntentResult; msg?: string; forText?: string }>({ status: "idle" });
  const cache = useRef(new Map<string, IntentResult>());
  const calls = useRef(0);
  const ctl = useRef<AbortController | null>(null);
  const off = useRef(false);

  const matches = useMemo(() => filterTypes(q), [q]);
  const searching = q.trim().length > 0;
  const text = q.trim();
  const key = norm(text);
  const eligible = text.length >= AI_MIN_CHARS && matches.length < 2;

  const ask = async (force = false) => {
    if (off.current || key.length < 4) return;
    const hit = cache.current.get(key);
    if (hit) { setAi({ status: "done", res: hit, forText: key }); return; }
    if (calls.current >= AI_MAX_CALLS) { if (force) setAi({ status: "error", msg: "Ya pedí muchas sugerencias. Usa los tipos de abajo o tu descripción." }); return; }
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c; calls.current += 1;
    setAi({ status: "loading", forText: key });
    try {
      const r = await api.intent(text, c.signal);
      cache.current.set(key, r);
      setAi({ status: "done", res: r, forText: key });
    } catch (e) {
      if (c.signal.aborted) return;
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) { off.current = true; setAi({ status: "idle" }); return; }
      setAi({ status: "error", msg: e instanceof ApiError && e.status === 429 ? "Muchas sugerencias seguidas. Espera un momento o usa los tipos de abajo." : "No pude sugerir ahora. Usa los tipos de abajo o tu descripción." });
    }
  };

  useEffect(() => {
    ctl.current?.abort();
    if (!eligible) { setAi((a) => (a.status === "idle" ? a : { status: "idle" })); return; }
    const hit = cache.current.get(key);
    if (hit) { setAi({ status: "done", res: hit, forText: key }); return; }
    const t = window.setTimeout(() => void ask(), AI_DELAY_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, eligible]);
  useEffect(() => () => ctl.current?.abort(), []);

  const bestBase = (): BaseTipo => (ai.res?.opciones[0]?.base_tipo ?? matches[0]?.base ?? "acceso");
  const chip = (p: ProjectType) => {
    const Icon = ICON[p.base], on = value?.key === p.id;
    return (
      <label key={p.id} className={`flex cursor-pointer items-start gap-2 border p-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${on ? "border-accent bg-accent-soft" : "border-line-strong hover:bg-surface-hover"}`}>
        <input type="radio" name="tp-type" className="sr-only" checked={on} onChange={() => onChange(fromType(p))} />
        <Icon width={20} height={20} className="mt-0.5 shrink-0 text-accent" />
        <span className="min-w-0"><span className="label block text-title font-semibold leading-tight text-ink">{p.label}</span><span className="block text-meta leading-snug text-ink-muted">{p.line}</span></span>
      </label>
    );
  };
  const grid = (xs: ProjectType[]) => <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">{xs.map(chip)}</div>;
  const featured = PROJECT_TYPES.filter((p) => p.featured);

  return (
    <div>
      {compact ? (
        <p className="label text-body font-semibold text-ink">Tipo de lugar{value && <> · <span className="font-normal text-ink-muted" data-testid="tp-current">{value.label}</span></>}</p>
      ) : (<>
        <p className="label font-semibold text-ink">¿Qué quieres estudiar?</p>
        <p className="mt-0.5 text-body text-ink-muted">Describe tu proyecto o elige un tipo. Con esto armamos la zona del mapa.</p>
      </>)}
      <label htmlFor="tp-q" className="sr-only">Describe tu proyecto o busca un tipo</label>
      <input id="tp-q" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void ask(true); } }} autoComplete="off" placeholder="Describe tu proyecto o busca un tipo (colegio, rotonda, mall…)" className={`field w-full text-body ${compact ? "mt-1 px-2 py-1.5" : "mt-2 px-3 py-2.5"}`} />

      {(ai.status !== "idle" || eligible) && ai.forText !== undefined || ai.status === "error" ? (
        <div className="mt-2" aria-live="polite" aria-busy={ai.status === "loading"}>
          {ai.status === "loading" && <div aria-label="Buscando sugerencias" className="grid gap-1.5 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse border border-line bg-surface-sunken" />)}</div>}
          {ai.status === "done" && ai.res && ai.forText === key && (
            <>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {ai.res.opciones.map((o, i) => {
                  const cat = typeById(o.tipo_catalogo_id), id = `ia:${o.tipo_catalogo_id ?? o.label}`, on = value?.key === id;
                  const Icon = ICON[o.base_tipo];
                  return (
                    <label key={i} className={`flex cursor-pointer items-start gap-2 border p-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${on ? "border-accent bg-accent-soft" : "border-line-strong hover:bg-surface-hover"}`}>
                      <input type="radio" name="tp-type" className="sr-only" checked={on} onChange={() => onChange({ key: id, label: o.label, descripcion: o.descripcion || cat?.line, base: o.base_tipo, catalogId: cat?.id ?? null })} />
                      <Icon width={20} height={20} className="mt-0.5 shrink-0 text-accent" />
                      <span className="min-w-0"><span className="label block text-title font-semibold leading-tight text-ink">{o.label}</span><span className="block text-meta leading-snug text-ink-muted">{o.descripcion}</span></span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-1 text-meta text-ink-subtle">{aiMark(ai.res.source)}. Puedes corregirlo.</p>
            </>
          )}
          {ai.status === "error" && <p className="border border-warning bg-warning-soft px-2 py-1 text-body text-ink">{ai.msg}</p>}
        </div>
      ) : null}

      {text.length >= 3 && (
        <button type="button" className={`btn btn-secondary btn-sm mt-2 ${value?.key === "libre" ? "border-accent" : ""}`} aria-pressed={value?.key === "libre"} onClick={() => onChange({ key: "libre", label: text, base: bestBase(), catalogId: null })}>Usar mi descripción tal cual</button>
      )}
      {value?.key === "libre" && <p className="mt-1 text-meta text-ink-subtle">Se preparará la zona como {BASE_WORD[value.base]} alrededor del punto que elijas.</p>}

      <div className="mt-3">
        {searching ? (
          matches.length ? (<><p className="label text-body font-semibold text-ink-muted">Tipos que coinciden ({matches.length})</p>{grid(matches)}</>) : <p className="text-body text-ink-muted">Ningún tipo del catálogo coincide{eligible ? "; espera la sugerencia o usa tu descripción." : ". Sigue escribiendo o usa tu descripción."}</p>
        ) : all ? (
          GROUPS.map((g) => <section key={g} className="mb-3"><h3 className="label text-body font-semibold text-ink-muted">{g}</h3>{grid(PROJECT_TYPES.filter((p) => p.group === g))}</section>)
        ) : compact ? null : (
          <><p className="label text-body font-semibold text-ink-muted">Más comunes</p>{grid(featured)}</>
        )}
        {!searching && <button type="button" className="btn btn-ghost btn-sm mt-1" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? "Ver menos" : `Ver todos los tipos (${PROJECT_TYPES.length})`}</button>}
      </div>
    </div>
  );
}
