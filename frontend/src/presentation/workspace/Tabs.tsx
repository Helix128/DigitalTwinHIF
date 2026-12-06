import { useRef, type ReactNode } from "react";
import { nextTabIndex } from "./tabKeys";

export interface TabDef<K extends string> { key: K; label: ReactNode; title?: string }

/** Lista de pestañas W3C: flechas, Home/End, tabindex itinerante y aria-controls en la pestaña activa. */
export function TabList<K extends string>({ id, label, tabs, value, onChange, className = "", tabClass, controls }: {
  id: string; label: string; tabs: TabDef<K>[]; value: K; onChange: (k: K) => void; className?: string;
  tabClass?: (selected: boolean) => string; controls?: Partial<Record<K, string>>;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const cur = Math.max(0, tabs.findIndex((t) => t.key === value));
  const onKey = (e: React.KeyboardEvent) => {
    const n = nextTabIndex(e.key, cur, tabs.length);
    if (n === null) return;
    e.preventDefault();
    onChange(tabs[n].key);
    refs.current[n]?.focus();
  };
  return (
    <div role="tablist" aria-orientation="horizontal" aria-label={label} className={className} onKeyDown={onKey}>
      {tabs.map((t, i) => {
        const sel = i === cur;
        return (
          <button key={t.key} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`${id}-tab-${t.key}`}
            aria-selected={sel} aria-controls={sel ? controls?.[t.key] ?? `${id}-panel-${t.key}` : undefined}
            tabIndex={sel ? 0 : -1} title={t.title} onClick={() => onChange(t.key)}
            className={tabClass ? tabClass(sel) : `label -mb-px border-b-2 py-2 text-[0.8125rem] ${sel ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ id, tabKey, children, className = "" }: { id: string; tabKey: string; children: ReactNode; className?: string }) {
  return <div role="tabpanel" id={`${id}-panel-${tabKey}`} aria-labelledby={`${id}-tab-${tabKey}`} tabIndex={0} className={className}>{children}</div>;
}
