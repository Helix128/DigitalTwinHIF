import { useId } from "react";
import { cardClass } from "../ui/surfaceClasses";

/** Vista del resumen de decisión (el tipo de dominio vive aparte). Presentacional puro. */
export interface DecisionBriefView {
  titular: string;
  resumen: string;
  opcion_id: string | null;
  compromisos: string[];
  que_falta: string[];
  que_hacer: string;
  advertencias: string[];
  source: "inkling" | "mistral" | "plantilla";
  nombresPorId?: Record<string, string>;
}

const copy = {
  sinGanadora: "Sin ganadora única",
  sugerida: "Opción sugerida:",
  plantilla: "Resumen automático (sin IA)",
  compromisos: "Qué ganas y qué pierdes",
  faltante: "Qué falta saber",
  hacer: "Qué hacer",
  sistema: "Del sistema, no de la IA",
};

function List({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return <ul className="mt-1 list-disc space-y-0.5 pl-5 text-body text-ink">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h4 id={id} className="label text-meta font-semibold text-ink-muted">{title}</h4>
      {children}
    </section>
  );
}

/** Tarjeta «Resumen para decidir». Las advertencias del sistema van aparte, nunca mezcladas con el texto de la IA. */
export function DecisionBriefCard({ brief }: { brief: DecisionBriefView }) {
  const name = brief.opcion_id === null ? null : (brief.nombresPorId?.[brief.opcion_id] ?? brief.opcion_id);
  const warnId = useId();
  return (
    <article aria-label="Resumen para decidir" className="space-y-3">
      <div className={cardClass("default", "md", "space-y-3")}>
        {brief.source === "plantilla" && <p className="text-micro text-ink-subtle">{copy.plantilla}</p>}
        <h3 className="text-2xl font-semibold leading-tight text-ink">{brief.titular}</h3>
        <p className="text-body text-ink-muted" data-testid="brief-option">
          {name === null ? copy.sinGanadora : <>{copy.sugerida} <strong className="font-semibold text-ink">{name}</strong></>}
        </p>
        <p className="text-body text-ink">{brief.resumen}</p>
        {brief.compromisos.length > 0 && <Block title={copy.compromisos}><List items={brief.compromisos} /></Block>}
        {brief.que_falta.length > 0 && <Block title={copy.faltante}><List items={brief.que_falta} /></Block>}
        <Block title={copy.hacer}><p className="mt-1 text-body text-ink">{brief.que_hacer}</p></Block>
      </div>
      {brief.advertencias.length > 0 && (
        <aside aria-labelledby={warnId} className="rounded-panel border border-dashed border-warning/50 bg-warning-soft p-3">
          <h4 id={warnId} className="label text-meta font-semibold text-warning">{copy.sistema}</h4>
          <List items={brief.advertencias} />
        </aside>
      )}
    </article>
  );
}
