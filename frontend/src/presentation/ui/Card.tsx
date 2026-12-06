import type { ElementType, HTMLAttributes } from "react";
import { cardClass, type CardPadding, type CardTone } from "./surfaceClasses";

type CardProps = HTMLAttributes<HTMLElement> & {
  /** Elemento HTML; usa `section` con aria-label/aria-labelledby cuando la tarjeta es una región. */
  as?: ElementType;
  tone?: CardTone;
  padding?: CardPadding;
};

/** Panel de marca: radio 12 px, filete y fondo por token. Un solo nivel; no anidar Cards. */
export function Card({ as: Tag = "div", tone = "default", padding = "md", className, ...rest }: CardProps) {
  return <Tag className={cardClass(tone, padding, className)} {...rest} />;
}
