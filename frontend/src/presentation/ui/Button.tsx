import type { ComponentPropsWithRef, ReactNode } from "react";
import { Spinner } from "./Loading";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "sm";

/** Clases del botón como función pura (probable sin DOM). Escala de marca: texto `body`. */
export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra?: string) =>
  ["btn", `btn-${variant}`, size === "sm" ? "btn-sm" : "", "text-body", extra].filter(Boolean).join(" ");

type Props = Omit<ComponentPropsWithRef<"button">, "className"> & {
  variant?: ButtonVariant; size?: ButtonSize;
  /** Operación en curso: muestra Spinner, marca aria-busy y bloquea reenvíos. */
  busy?: boolean;
  icon?: ReactNode;
  className?: string;
};

/** Botón único del panel: primario (una sola acción por contexto), secundario y fantasma. */
export function Button({ variant = "secondary", size = "md", busy = false, icon, className, children, disabled, type = "button", ...rest }: Props) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  );
}
