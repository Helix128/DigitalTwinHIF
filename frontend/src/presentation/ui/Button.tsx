import type { ComponentPropsWithRef, ReactNode } from "react";
import { Spinner } from "./Loading";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "md" | "sm";

/** Clases del botón como función pura (probable sin DOM). Escala de marca: texto `body`. */
export const buttonClass = (variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra?: string) =>
  ["btn", `btn-${variant}`, size === "sm" ? "btn-sm" : "", "text-body", extra].filter(Boolean).join(" ");

/** Atributos de un botón ocupado: aria-busy + aria-disabled (sin `disabled`, para conservar el foco). */
export const busyProps = (busy: boolean): { "aria-busy"?: true; "aria-disabled"?: true } =>
  busy ? { "aria-busy": true, "aria-disabled": true } : {};

type Props = Omit<ComponentPropsWithRef<"button">, "className"> & {
  variant?: ButtonVariant; size?: ButtonSize;
  /** Operación en curso: muestra Spinner, marca aria-busy y bloquea reenvíos. */
  busy?: boolean;
  icon?: ReactNode;
  className?: string;
};

/** Botón único del panel: primario (una sola acción por contexto), secundario y fantasma. */
export function Button({ variant = "secondary", size = "md", busy = false, icon, className, children, disabled, type = "button", onClick, ...rest }: Props) {
  // Con `busy` NO se usa `disabled` real: un botón deshabilitado pierde el foco y el teclado cae a <body>.
  const props = busyProps(busy);
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled} {...rest} {...props} onClick={busy ? undefined : onClick}>
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  );
}
