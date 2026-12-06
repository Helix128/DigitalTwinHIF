import { createContext, createElement, useContext, type ReactNode } from "react";
import type { AppApi } from "./ports";

const Ctx = createContext<AppApi | null>(null);

/** Inyección del puerto de API: se compone en main.tsx con la implementación de infrastructure. */
export function ApiProvider({ api, children }: { api: AppApi; children: ReactNode }) {
  return createElement(Ctx.Provider, { value: api }, children);
}

export function useApi(): AppApi {
  const a = useContext(Ctx);
  if (!a) throw new Error("ApiProvider ausente: compón la API en main.tsx.");
  return a;
}
