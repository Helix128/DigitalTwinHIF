import type { HTMLAttributes } from "react";
import { badgeClass, type BadgeTone } from "./surfaceClasses";

type BadgeProps = HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone };

/** Etiqueta compacta de control (radio 6 px). Siempre lleva texto; el tono refuerza, no sustituye. */
export function Badge({ tone = "neutral", className, ...rest }: BadgeProps) {
  return <span className={badgeClass(tone, className)} {...rest} />;
}
