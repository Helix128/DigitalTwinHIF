import { useState } from "react";
import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";

const steps = [
  "Antecedentes del proyecto",
  "Intervención y comparación",
  "Hitos y derrames",
  "Costo del atraso y exportación",
];

export function StudyGuide() {
  const [step, setStep] = useState<number | null>(null);

  if (step === null) return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStep(0)}>Iniciar recorrido guiado</button>
  );

  return (
    <section aria-label="Recorrido guiado" className="space-y-2 border-l-2 border-accent bg-accent-soft px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="label font-semibold">Paso {step + 1} de {steps.length}</h3>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep(null)}>Cerrar recorrido</button>
      </div>
      <div aria-live="polite">
        <p className="font-semibold">{steps[step]}</p>
        {step === 0 && <>
          <p>Elige un proyecto en la barra superior. En Respuesta → Fuentes puedes consultar antecedentes del MOP, SEIA, Contraloría y Red Movilidad cuando estén disponibles para la zona.</p>
          <p className="mt-2">Para Tajamar, revisa el programa Santiago Centro–Oriente en el <a className="underline" href="https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Decreto-Supremo-N%C2%B0-318-2013.pdf#page=3" target="_blank" rel="noreferrer">Decreto Supremo MOP N.º 318 de 2013 (PDF)</a> · publicado.</p>
        </>}
        {step === 1 && <p>Describe un cambio, adjunta el antecedente si lo tienes y revisa los supuestos del borrador antes de confirmar. También puedes simular la propuesta del estudio para comparar Base y Propuesta con los mismos viajes.</p>}
        {step === 2 && <p>En Escenario, selecciona la carga media si corresponde y pulsa los hitos del reproductor. Compara las colas y verifica en qué tramo aparece el primer derrame (spillback) <HelpTip label="derrame o spillback" text={GLOSSARY.spillback} />. Las cifras son resultados del modelo basados en supuestos.</p>}
        {step === 3 && <p>Abre Respuesta → Costo y calcula el VPN del atraso con tus supuestos. Usa «Exportar Executive Brief» o «.md» en la barra superior para descargar la comparación con las fuentes consultadas.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm" disabled={step === 0} onClick={() => setStep(step - 1)}>Anterior</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep(step + 1 < steps.length ? step + 1 : null)}>
          {step + 1 === steps.length ? "Finalizar" : "Siguiente"}
        </button>
      </div>
    </section>
  );
}
