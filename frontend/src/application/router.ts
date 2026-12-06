import { createElement, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

/** Router mínimo con History API (sin dependencias). */
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") window.addEventListener("popstate", notify);

function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
const snapshot = () => window.location.pathname + window.location.search;

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === snapshot()) return;
  if (opts.replace) window.history.replaceState(null, "", to); else window.history.pushState(null, "", to);
  window.scrollTo(0, 0);
  notify();
}

export interface Route { path: string; query: URLSearchParams }

export function useRoute(): Route {
  const full = useSyncExternalStore(subscribe, snapshot, () => "/");
  const u = new URL(full, "http://x");
  return { path: u.pathname.replace(/\/+$/, "") || "/", query: u.searchParams };
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: string };

/** Enlace interno: navega sin recargar; respeta ctrl/cmd-clic y botón central. */
export function Link({ to, onClick, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return createElement("a", { ...rest, href: to, onClick: handle });
}
