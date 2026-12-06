import { Suspense, lazy, useState } from "react";
import { Link } from "../../application/router";
import { KarpArch } from "../../components/brand/RemusMark";
import { AppShell } from "../shell/AppShell";
import type { LandingStep } from "./LandingScene";
import flowNetwork from "./flow-network.svg?raw";
import { NetworkComparison } from "./NetworkComparison";
import "./landing.css";

const LandingScene = lazy(() => import("./LandingScene"));

const FLOW = [
  { id: "definir", label: "Definir", summary: "Caso, cruce y cambio.", detail: "Delimita el cruce, corredor o acceso que quieres estudiar." },
  { id: "comparar", label: "Comparar", summary: "Base y Propuesta.", detail: "Compara ambos escenarios con los mismos viajes solicitados." },
  { id: "rastrear", label: "Rastrear", summary: "Colas y efectos indirectos.", detail: "Comprueba si una cola se traslada o bloquea el tramo anterior." },
  { id: "decidir", label: "Decidir", summary: "Costo del atraso y evidencia.", detail: "Revisa el costo del atraso como rango y consulta las fuentes que sostienen el veredicto." },
] as const;

const JOURNEY = ["Caso", "Simular", "Veredicto", "Costo", "Evidencia"] as const;

const STATION_MARKS = [
  "M4 11V4h7m2 0h7v7m0 2v7h-7m-2 0H4v-7",
  "M3 16h5c4 0 4-8 8-8h5M3 16h18",
  "m4 12 5 5L20 6",
  "M4 7v10m0-5h16m0-5v10",
  "M5 3h10l4 4v14H5zM9 11h6m-6 4h6",
];

const SOURCES = [
  ["Observado", "var(--status-observado)"],
  ["Publicado", "var(--status-publicado)"],
  ["Estimado", "var(--status-estimado)"],
  ["Supuesto", "var(--status-supuesto)"],
] as const;

const STUDIES = [
  { title: "Andrés Bello–Nueva Tajamar", detail: "Coordinación semafórica y fase peatonal", id: "demo:costanera_nueva_tajamar" },
  { title: "Holanda–Hospital Metropolitano", detail: "Secuencia de obra y acceso asistencial", id: "demo:costanera_holanda_hospital" },
] as const;

const POSES = {
  definir: "M8 24H28V9H60V35H28V24",
  comparar: "M8 24H32C42 24 42 10 54 10H88",
  rastrear: "M8 24H32C53 24 51 37 67 37H88",
  decidir: "M8 24H34C50 24 50 9 66 9H88M34 24C50 24 50 38 66 38H88",
};

function RoutePose({ step }: { step: LandingStep }) {
  return <svg key={step} className="route-pose" viewBox="0 0 100 48" aria-hidden="true">
    <path d="M8 24H88M34 4V44" className="construction" />
    <path d={POSES[step]} pathLength="1" className="pose-line" />
    <circle cx="8" cy="24" r="3" className="pose-origin" />
    <circle cx={step === "definir" ? 28 : 88} cy={{ definir: 24, comparar: 10, rastrear: 37, decidir: 38 }[step]} r="4" className="pose-end" />
  </svg>;
}

function StreetSection() {
  return <figure className="street-section">
    <figcaption>Esquema · Corte longitudinal</figcaption>
    <svg viewBox="0 0 640 112" aria-hidden="true">
      <defs><pattern id="cut-hatch" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M-1 1l2-2M0 9l9-9M8 10l2-2" /></pattern></defs>
      <path d="M6 82H634V100H6Z" fill="url(#cut-hatch)" />
      <path d="M62 106V14M540 106V14" className="construction" />
      <path d="M540 62C540 12 493 16 458 16H106Q62 16 62 49m-6-7 6 7 6-7" pathLength="1" className="section-active" />
      <path d="M20 80V61h30v19m507 0V39h20v41m0-2V51h38v29" />
      {[120, 168, 216, 264, 312, 360, 408, 456].map(x => <g key={x} transform={`translate(${x} 65)`}><path d="M0 10V5l6-1 5-7h14l7 7 5 2v4Z" /><circle cx="8" cy="11" r="3" /><circle cx="29" cy="11" r="3" /></g>)}
    </svg>
    <div className="section-dim"><span>Acceso anterior</span><span>Cruce intervenido</span></div>
  </figure>;
}

function SceneFallback({ step }: { step: LandingStep }) {
  return <div className="landing-scene" aria-hidden="true"><div className="landing-scene-fallback" data-step={step} dangerouslySetInnerHTML={{ __html: flowNetwork }} /></div>;
}

export function LandingPage() {
  const [activeStep, setActiveStep] = useState<LandingStep>("comparar");
  const selectedStep = FLOW.find((step) => step.id === activeStep)!;

  return (
    <AppShell>
      <main id="contenido" className="landing">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-blueprint"><Suspense fallback={<SceneFallback step={activeStep} />}><LandingScene step={activeStep} /></Suspense></div>
          <div className="landing-hero-copy">
            <p className="landing-descriptor">Gemelo digital de movilidad</p>
            <h1 id="landing-title"><span className="hero-title-first">No planifiques</span>{" "}<span className="hero-title-middle">a ciegas.</span>{" "}<span className="hero-title-last">Prueba Remus.</span></h1>
            <p className="landing-purpose">Si alargas el verde aquí, ¿qué pasa una cuadra más allá? Prueba el cambio con los mismos viajes y sigue la fila de un cruce al siguiente.</p>
            <div className="landing-actions">
              <Link to="/proyectos?nuevo=1" className="btn btn-primary">Validar un proyecto</Link>
              <a href="#como-funciona" className="landing-secondary-link">Ver el flujo <span aria-hidden="true">↓</span></a>
            </div>
          </div>
          <p className="landing-plan-caption">Esquema de evaluación · trazos conceptuales, sin resultados de tráfico.</p>
        </section>

        <section id="como-funciona" className="landing-flow" aria-label="Flujo de decisión de Remus">
          <ol className="landing-flow-list">
            {FLOW.map((step, index) => <li key={step.id}>
              <button
                type="button"
                aria-pressed={activeStep === step.id}
                onClick={() => setActiveStep(step.id)}
              >
                <span className="landing-flow-node" aria-hidden="true">0{index + 1}</span>
                <span className="landing-flow-copy"><strong>{step.label}</strong><small>{step.summary}</small></span>
              </button>
            </li>)}
          </ol>
          <div className="pose-row"><RoutePose step={activeStep} /><p className="landing-flow-detail" aria-live="polite">
            <span className="landing-flow-selected-text">{selectedStep.detail}</span>
            {activeStep === "comparar" && <span className="landing-flow-current-row">
              <span className="landing-comparison-legend" role="group" aria-label="Base con línea continua; Propuesta con línea discontinua">
                <span><i className="landing-line-base" aria-hidden="true" />Base</span>
                <span><i className="landing-line-proposal" aria-hidden="true" />Propuesta</span>
              </span>
              <span className="landing-balance">Completados + pendientes = solicitados.</span>
            </span>}
          </p></div>
        </section>

        <NetworkComparison />

        <section className="landing-ripple" aria-labelledby="ripple-title">
          <div className="landing-ripple-heading">
            <p>Efecto indirecto</p>
            <h2 id="ripple-title">¿Dónde termina la fila?</h2>
          </div>
          <div className="landing-ripple-copy"><p>Karp simula los viajes y calcula cuánto tiempo se pierde y cuántos vehículos quedan en cada fila. En Remus puedes comparar los dos escenarios, cruce por cruce, antes de tocar un semáforo.</p></div>
          <StreetSection />
        </section>

        <section className="landing-journey" aria-label="Recorrido completo">
          <p className="landing-section-label">De principio a decisión</p>
          <ol>{JOURNEY.map((step, index) => <li key={step}><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d={STATION_MARKS[index]} /></svg></span>{step}</li>)}</ol>
        </section>

        <section className="landing-evidence" aria-labelledby="evidence-title">
          <div>
            <p className="landing-section-label">Decisión del proyecto</p>
            <h2 id="evidence-title">¿Cuánto costaría esperar?</h2>
            <div className="decision-branches"><svg className="decision-fork" preserveAspectRatio="none" viewBox="0 0 180 60" aria-hidden="true"><path pathLength="1" d="M2 30H65C100 30 95 8 130 8H175M65 30C100 30 95 52 130 52H175"/><circle cx="175" cy="8" r="3"/><circle cx="175" cy="52" r="3"/></svg>
            <p><strong>Costo del atraso.</strong> Si la obra empieza un mes después, ¿cuánto cambia el costo? Revisa el rango estimado y los supuestos del cálculo.</p>
            <p><strong>Evidencia.</strong> Consulta los antecedentes públicos que localiza Croma y lleva sus fuentes al informe de revisión.</p></div>
          </div>
          <ul className="landing-sources">
            {SOURCES.map(([name, color]) => <li key={name}><i style={{ backgroundColor: color }} aria-hidden="true" />{name}</li>)}
          </ul>
        </section>

        <section className="landing-studies" aria-labelledby="studies-title">
          <div className="landing-studies-heading"><div><p className="landing-section-label">Casos de demostración</p><h2 id="studies-title">Explora los escenarios piloto.</h2></div><p>Ejemplos de la red Costanera Center.</p></div>
          <ul>
            {STUDIES.map((study) => <li key={study.id}>
              <div><h3>{study.title}</h3><p>{study.detail}</p></div>
              <Link to={`/mesa?p=${encodeURIComponent(study.id)}`}>Abrir estudio <span aria-hidden="true">↗</span></Link>
            </li>)}
          </ul>
        </section>

        <footer className="landing-footer">
          <span className="landing-powered"><KarpArch size={16} /> Impulsado por Karp</span>
          <Link to="/proyectos?nuevo=1" className="btn btn-primary">Validar un proyecto</Link>
        </footer>
      </main>
    </AppShell>
  );
}
