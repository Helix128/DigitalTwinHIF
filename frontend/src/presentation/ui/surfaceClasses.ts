/** Clases Tailwind de Card/Badge como funciones puras (probables sin DOM). Solo tokens y utilidades de marca. */
export type CardTone = "default" | "elevated" | "sunken";
export type CardPadding = "none" | "sm" | "md" | "lg";
export type BadgeTone = "neutral" | "accent" | "positive" | "warning" | "negative";

const CARD_TONE: Record<CardTone, string> = {
  default: "bg-surface",
  elevated: "bg-surface-elevated",
  sunken: "bg-surface-sunken",
};
const CARD_PAD: Record<CardPadding, string> = { none: "", sm: "p-3", md: "p-3.5", lg: "p-4" };

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: "bg-surface-hover text-ink-muted",
  accent: "bg-accent-soft text-ink",
  positive: "bg-positive-soft text-positive",
  warning: "bg-warning-soft text-warning",
  negative: "bg-negative-soft text-negative",
};

const join = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(" ");

export const cardClass = (tone: CardTone = "default", padding: CardPadding = "md", extra?: string) =>
  join("rounded-panel border border-line", CARD_TONE[tone], CARD_PAD[padding], extra);

export const badgeClass = (tone: BadgeTone = "neutral", extra?: string) =>
  join("label inline-flex items-center whitespace-nowrap rounded-control px-1.5 py-0.5 text-[0.75rem] font-semibold", BADGE_TONE[tone], extra);
