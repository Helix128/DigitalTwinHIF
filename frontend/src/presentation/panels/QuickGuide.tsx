import type { ReactNode } from "react";
import type { DataStatus } from "../../domain/types";
import { GLOSSARY } from "../../application/glossary";
import { StatusBadge } from "../dashboard/StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconClose } from "../ui/icons";

const STATUSES: DataStatus[] = ["observado", "publicado", "estimado", "supuesto"];

/** Guía de 30 s, colapsable y descartable (no modal): se abre de nuevo con el botón «Cómo leer esta demo». */
export function QuickGuide({ onClose }: { onClose: () => void }) {
  return (
    <section id="quick-guide" aria-labelledby="guide-title" className="panel mx-4 mt-4 px-4 py-3 sm:mx-6">
      <div className="flex items-start justify-between gap-4">
        <h2 id="guide-title" className="text-base font-semibold">Cómo leer esta demo en 30 s</h2>
        <button type="button" onClick={onClose} className="btn btn-ghost -mr-2 -mt-1 px-2 py-1 text-xs" aria-label="Ocultar guía">
          <IconClose width={14} height={14} /> Ocultar
        </button>
      </div>
      <ol className="mt-2 grid gap-x-6 gap-y-3 text-sm text-ink-muted md:grid-cols-2 xl:grid-cols-4">
        <Step n={1} title="Elige un caso y prepara la demo">
          «Preparar Demo» simula la propuesta con carga media, enciende las capas del mapa y calcula el costo del atraso.
        </Step>
        <Step n={2} title="Mira dónde se forman las colas">
          Cada tramo se colorea según su cola, de verde a rojo. Un halo rojo en la propuesta indica que la fila se traslada a otro acceso{" "}
          <HelpTip label="spillback" text={GLOSSARY.spillback} />.
        </Step>
        <Step n={3} title="Compara con los mismos viajes">
          La demora total <HelpTip label="demora total" text={GLOSSARY.delay} /> y las horas-persona solo valen si el balance de viajes cuadra en ambos escenarios{" "}
          <HelpTip label="balance de viajes" text={GLOSSARY.balance} />.
        </Step>
        <Step n={4} title="Usa las palancas del costado">
          Evidencia pública (Croma), borrador con IA que exige tu confirmación (Mistral) y rango VPN del atraso{" "}
          <HelpTip label="rango VPN B2B" text={GLOSSARY.vpn} />.
        </Step>
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-2.5 text-xs text-ink-subtle">
        <span>Cada cifra declara su procedencia; pasa el cursor o enfoca una etiqueta para ver qué significa:</span>
        {STATUSES.map((st) => <StatusBadge key={st} status={st} focusable />)}
      </div>
    </section>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">{n}</span>
      <div>
        <p className="font-semibold text-ink">{title}</p>
        <p className="mt-0.5 leading-relaxed">{children}</p>
      </div>
    </li>
  );
}
