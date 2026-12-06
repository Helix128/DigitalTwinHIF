// REMUS · isotipo "Acueducto Gemelo" (grilla 48, r=12, separación=12, trazo 5, aire de cruce 3).
// Geometría exacta en paths rellenos: funciona sobre cualquier fondo, sin máscaras.
// Uso: <RemusMark size={28} />            → D5 sobre fondo oscuro (Travertino + Verdigris)
//      <RemusMark size={28} tone="light" /> → sobre papel (Basalto + Verdigris Profundo)
//      <RemusLockup />                       → isotipo + REMUS para la barra de la app (L6)
import type { CSSProperties } from "react";

const ARCH1_L =
  "M3.5 40V24A14.5 14.5 0 0 1 20 9.6386A17.5 17.5 0 0 0 15 14.9861A9.5 9.5 0 0 0 8.5 24V40Z";
const ARCH1_R =
  "M31 17.5774A14.5 14.5 0 0 1 32.5 24V40H27.5V24A9.5 9.5 0 0 0 26 18.8765A6.5 6.5 0 0 1 31 17.5774Z";
const ARCH2 = "M15.5 40V24A14.5 14.5 0 0 1 44.5 24V40H39.5V24A9.5 9.5 0 0 0 20.5 24V40Z";

type Tone = "dark" | "light" | "mono";

const TONES: Record<Tone, { real: string; twin: string }> = {
  dark: { real: "var(--remus-text, #F7F4EF)", twin: "var(--karp-accent, #2DD4BF)" },
  light: { real: "#09090B", twin: "#0F766E" }, // fijo «sobre papel» (Basalto + Verdigris Profundo), independiente del tema
  mono: { real: "currentColor", twin: "currentColor" },
};

export function RemusMark({
  size = 28,
  tone = "dark",
  tight = true,
  title = "REMUS",
  style,
}: {
  size?: number;
  tone?: Tone;
  /** true: caja ajustada al dibujo (41 × 30.5). false: grilla completa 48 × 48. */
  tight?: boolean;
  title?: string;
  style?: CSSProperties;
}) {
  const c = TONES[tone];
  const vb = tight ? "3.5 9.5 41 30.5" : "0 0 48 48";
  const w = tight ? (size * 41) / 30.5 : size;
  return (
    <svg width={w} height={size} viewBox={vb} role="img" aria-label={title} style={style}>
      <path d={ARCH1_L} fill={c.real} />
      <path d={ARCH1_R} fill={c.real} />
      <path d={ARCH2} fill={c.twin} />
    </svg>
  );
}

/** Barra superior de la app (lockup L6): isotipo + REMUS. Con este lockup el botón dice "Optimizar con Karp". */
export function RemusLockup({ height = 26, tone = "dark" as Tone }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "flex-end", gap: height * 0.42 }}>
      <RemusMark size={height} tone={tone} />
      <span
        style={{
          fontFamily: "var(--font-display)",
          fontWeight: 700,
          fontSize: height * 0.86,
          lineHeight: 0.76,
          letterSpacing: "0.22em",
          color: tone === "light" ? "#09090B" : "var(--remus-text, #F7F4EF)",
        }}
      >
        REMUS
      </span>
    </span>
  );
}

/** Sello Karp: el arco gemelo solo. Para el badge "Powered by Karp" y el botón del optimizador. */
export function KarpArch({ size = 14, color = "var(--karp-accent, #2DD4BF)" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M9.5 40V24A14.5 14.5 0 0 1 38.5 24V40H33.5V24A9.5 9.5 0 0 0 14.5 24V40Z" fill={color} />
    </svg>
  );
}
