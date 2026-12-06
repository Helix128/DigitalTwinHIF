import { Link } from "../../application/router";
import { AppShell } from "../shell/AppShell";

const STEPS = [
  { n: "1", t: "Elige o crea tu zona", d: "Parte de una demo o marca en el mapa el cruce, acceso o calle que quieres estudiar." },
  { n: "2", t: "Prueba un cambio", d: "Cambia un semáforo, un acceso o una pista, o pídele un borrador al asistente y revísalo tú." },
  { n: "3", t: "Lee el resultado con sus fuentes", d: "Compara antes y después con los mismos viajes: demora, filas y costo, cada cifra con su origen." },
];

const TAGS = [
  ["observado", "var(--status-observado)"], ["publicado", "var(--status-publicado)"],
  ["estimado", "var(--status-estimado)"], ["supuesto", "var(--status-supuesto)"],
] as const;

/** Ilustración liviana: dos tramos de calle, antes (fila larga) y después (fila corta). */
function FlowArt() {
  const lane = (y: number, cars: number[], color: string) => (
    <g>
      <line x1="20" x2="380" y1={y} y2={y} stroke="var(--border-strong)" strokeWidth="26" strokeLinecap="round" />
      <line x1="30" x2="370" y1={y} y2={y} stroke="var(--surface-elevated)" strokeWidth="1.5" strokeDasharray="10 12" />
      {cars.map((x) => <rect key={x} x={x} y={y - 6} width="16" height="12" rx="3" fill={color} />)}
    </g>
  );
  return (
    <svg viewBox="0 0 400 230" role="img" aria-label="Dibujo de dos calles: antes con una fila larga de autos y después con una fila corta" className="h-auto w-full">
      <text x="20" y="22" className="label" fill="var(--ink-muted)" fontSize="13">Antes</text>
      {lane(60, [130, 150, 170, 190, 210, 230, 250, 270, 290, 310], "var(--chart-base)")}
      <text x="20" y="132" className="label" fill="var(--ink-muted)" fontSize="13">Con el cambio</text>
      {lane(170, [250, 290, 330], "var(--positive)")}
      <line x1="360" x2="360" y1="38" y2="82" stroke="var(--negative)" strokeWidth="3" />
      <line x1="360" x2="360" y1="148" y2="192" stroke="var(--positive)" strokeWidth="3" />
    </svg>
  );
}

export function LandingPage() {
  return (
    <AppShell>
      <main>
        <section className="relative overflow-hidden border-b border-line">
          <div className="contour-field pointer-events-none absolute inset-0 opacity-[0.12]" aria-hidden />
          <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:py-20">
            <div>
              <span className="label inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-3 py-0.5 text-xs font-medium text-accent">
                <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />
                Powered by Karp
              </span>
              <h1 className="mt-3 text-[2rem] font-semibold leading-tight text-ink sm:text-[2.5rem]">Prueba tu proyecto en la ciudad antes de construirlo.</h1>
              <p className="mt-4 max-w-xl text-[1.0625rem] text-ink-muted">Remus prueba cambios de tránsito (semáforos, accesos, pistas) en un gemelo digital antes de hacerlos en la calle, y muestra demora, filas y costo con la misma demanda.</p>
              <p className="mt-2.5 text-sm font-medium text-ink">No planifiques a ciegas. Prueba Remus.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/mesa" className="btn btn-primary">Probar una demo</Link>
                <Link to="/proyectos?nuevo=1" className="btn btn-secondary">Crear proyecto</Link>
              </div>
            </div>
            <div className="rounded-panel border border-line bg-surface-elevated p-4"><FlowArt /></div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="pasos">
          <h2 id="pasos" className="text-xl font-semibold text-ink">Cómo funciona</h2>
          <ol className="mt-5 grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="rounded-panel border border-line bg-surface-elevated p-4">
                <span className="label text-ink-subtle">Paso {s.n}</span>
                <h3 className="mt-1 text-[1.0625rem] font-semibold text-ink">{s.t}</h3>
                <p className="mt-1.5 text-sm text-ink-muted">{s.d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-line bg-surface-elevated">
          <div className="mx-auto max-w-6xl px-4 py-10">
            <h2 className="text-lg font-semibold text-ink">Cada cifra dice de dónde viene</h2>
            <p className="mt-2 max-w-2xl text-sm text-ink-muted">Las cifras llevan una marca para que no se confunda una proyección con un dato medido. Un resultado de Remus es una estimación del modelo, no una medida aprobada.</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {TAGS.map(([t, c]) => (
                <li key={t} className="label flex items-center gap-1.5 rounded-control border border-line px-2 py-1 text-sm text-ink"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} />{t}</li>
              ))}
            </ul>
          </div>
        </section>
      </main>
    </AppShell>
  );
}
