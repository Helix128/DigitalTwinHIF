import { useEffect, useRef, useState } from "react";

const segments = [
  [0, 1.7],
  [2, 4.8],
  [5, 7.6],
  [8, 11.7],
] as const;

const chapters = [
  [
    "La misma demanda",
    "Entran doce vehículos a la avenida. En los dos escenarios, el primer semáforo se queda en verde unos segundos más.",
  ],
  [
    "La fila vuelve atrás",
    "Cuatro llegan a destino. Los otros ocho se encuentran con un semáforo en rojo. La fila crece hasta tapar el cruce que acababan de pasar.",
  ],
  [
    "Volvamos al primer verde",
    "Vuelven a entrar los mismos doce vehículos. Esta vez puedes cambiar cuándo abre el segundo semáforo y seguir al último auto hasta el final.",
  ],
  [
    "Dos verdes coordinados",
    "En Remus puedes probar otro horario para el segundo semáforo. Si el grupo lo encuentra en verde, once llegan a destino y solo uno sigue en camino al terminar el ensayo.",
  ],
];

function Block({ x, y, height }: { x: number; y: number; height: number }) {
  return (
    <g transform={`translate(${x} ${y})`} strokeWidth=".8">
      <path className="block-front" d={`M0 0v-${height}l18 9v${height}z`} />
      <path className="block-side" d={`M18 9v-${height}l24 -8v${height}z`} />
      <path className="block-roof" d={`M0 -${height}l24 -8 18 9 -24 8z`} />
    </g>
  );
}

function Network({ tested, phase }: { tested: boolean; phase: number }) {
  const finished = phase === 3 || (!tested && phase === 1);
  const count = finished ? (tested ? 11 : 4) : 0;
  return (
    <figure
      className="network-print"
      data-wire={phase === 0 || phase === 2}
      data-focus={tested && phase === 3}
      data-blocked={!tested && finished}
    >
      <figcaption>
        {tested ? "Cambio ensayado" : "Cambio sin ensayar"}
      </figcaption>
      <svg viewBox="0 0 360 148" aria-hidden="true">
        <g transform="translate(0 16)">
          <g className="city-blocks">
            {[0, 1, 2, 3, 4, 5].flatMap((i) =>
              [-1, 1].map((side) => (
                <Block
                  key={i + ":" + side}
                  x={23 + i * 52}
                  y={62 - i * 4 + side * 26}
                  height={8 + ((i * 7 + (side + 1) * 4) % 23)}
                />
              )),
            )}
          </g>
          <g transform="translate(0 70) skewY(-5)">
            <path className="road-bed" d="M0 0H360 M132 -35v70 M235 -35v70" />
            <path className="road-axis" d="M0 0H360 M132 -35v70 M235 -35v70" />
            {[132, 235].map((x) => (
              <g key={x} transform={`translate(${x} 0)`}>
                <path className="signal-leader" d="M0 -10v-22h10" />
                <circle
                  data-downstream={x === 235}
                  className="signal-lamp"
                  cx="12"
                  cy="-32"
                  r="3"
                />
              </g>
            ))}
            {Array.from({ length: 12 }, (_, i) => {
              const x = finished
                ? i < count
                  ? 362 + i * 8
                  : 231 - (i - count) * 15
                : 124 - i * 10;
              return (
                <g
                  key={i}
                  className="road-car"
                  style={{ transform: `translateX(${x}px)` }}
                >
                  <path d="M0 1V-1l2-.6 1.5-2.2h3l2 2.2 1.2.5v2.4H0Z" />
                  <path className="windshield" d="M3-1.7l1-1.3h2l1.2 1.3Z" />
                  <circle className="tire" cx="2" cy="1.9" r="1" />
                  <circle className="tire" cx="7.6" cy="1.9" r="1" />
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <p>
        {finished
          ? `${count} en destino · ${12 - count} ${12 - count === 1 ? "pendiente" : "pendientes"}`
          : "12 viajes solicitados"}
      </p>
    </figure>
  );
}

export function NetworkComparison() {
  const track = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(preference.matches);
    const updateVisibility = () => setPageVisible(!document.hidden);
    preference.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      preference.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.1 },
    );
    if (track.current) observer.observe(track.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const player = video.current;
    if (!player || !ready || failed) return;
    const [start, end] = segments[phase];
    let frame = 0;
    let timer = 0;
    let cancelled = false;
    player.pause();
    if (!visible || !pageVisible) return;
    player.currentTime = reducedMotion ? end : start;
    if (!reducedMotion) {
      const stopAtPose = () => {
        if (player.currentTime >= end) {
          player.pause();
          player.currentTime = end;
          if (phase < chapters.length - 1) {
            timer = window.setTimeout(() => select(phase + 1), 2000);
          }
        } else frame = requestAnimationFrame(stopAtPose);
      };
      player
        .play()
        .then(() => {
          if (!cancelled) frame = requestAnimationFrame(stopAtPose);
        })
        .catch(() => {
          if (!cancelled) player.currentTime = end;
        });
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      player.pause();
    };
  }, [phase, ready, failed, visible, pageVisible, reducedMotion]);
  function select(index: number) {
    setPhase(index);
  }
  return (
    <section
      ref={track}
      className="network-track"
      aria-labelledby="network-title"
    >
      <div className="network-stage">
        <div className="network-sheet">
          <p className="landing-section-label">
            Ensayo de red · Ejemplo supuesto
          </p>
          <h2 id="network-title">Una avenida, dos decisiones.</h2>
          {failed ? (
            <div className="network-pair">
              <Network tested={false} phase={phase} />
              <Network tested phase={phase} />
            </div>
          ) : (
            <figure className="network-film">
              <video
                ref={video}
                src="/media/avenida.webm"
                poster="/media/avenida-poster.webp"
                muted
                playsInline
                preload="metadata"
                aria-hidden="true"
                onLoadedMetadata={() => setReady(true)}
                onError={() => setFailed(true)}
              />

            </figure>
          )}
          <div className="network-controls" aria-label="Etapas del ensayo">
            {["Entrada", "Bloqueo", "Rebobinar", "Ajuste"].map((label, i) => (
              <button
                key={label}
                aria-pressed={phase === i}
                onClick={() => select(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="network-reading">
            <h3>{chapters[phase][0]}</h3>
            <p>{chapters[phase][1]}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
