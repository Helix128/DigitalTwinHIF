import { useState } from "react";
import { optionsApi } from "../../infrastructure/api/options";
import type { ComparableRef, NearbyCaseRef } from "../../domain/options";
import { StatusBadge } from "../dashboard/StatusBadge";
import { Button } from "../ui/Button";
import { LoadingBanner } from "../ui/Loading";
import { optionsCopy } from "../copy/options";

const t = optionsCopy.refs;
const safe = (u: string) => (/^https?:\/\//i.test(u) ? u : null);
const money = (c: ComparableRef) => `${c.amount.toLocaleString("es-CL", { maximumFractionDigits: 2 })} ${c.currency}`;

function Link({ url }: { url: string }) {
  const u = safe(url);
  return u ? <a href={u} target="_blank" rel="noreferrer noopener" className="text-accent underline underline-offset-2">{t.open}</a> : null;
}

/** «Referencias de costo» y «Casos similares»: lectura de GET /references/comparables y /nearby, con fecha, fuente y estado. */
export function OptionsReferences() {
  const [data, setData] = useState<{ comparables: ComparableRef[]; nearby: NearbyCaseRef[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setLoading(true); setError(null);
    Promise.all([optionsApi.comparables(), optionsApi.nearby()])
      .then(([c, n]) => setData({ comparables: c.records, nearby: n.records }))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : t.error))
      .finally(() => setLoading(false));
  };
  return (
    <div className="space-y-2">
      <p className="text-meta text-ink-muted">{t.help}</p>
      {!data && <Button variant="secondary" size="sm" busy={loading} onClick={load}>{loading ? t.loading : t.load}</Button>}
      <div aria-live="polite">{loading && <LoadingBanner compact title={t.loading} />}</div>
      {error && <p role="alert" className="text-body text-negative">{t.error} <span className="text-meta">{error}</span></p>}
      {data && (
        <>
          <section aria-label={t.comparablesTitle(data.comparables.length)}>
            <h4 className="text-body font-semibold text-ink">{t.comparablesTitle(data.comparables.length)}</h4>
            {data.comparables.length === 0 ? <p className="text-meta text-ink-muted">{t.comparablesEmpty}</p> : (
              <ul className="mt-1 divide-y divide-line border-y border-line">
                {data.comparables.map((c) => (
                  <li key={c.id} className="py-1.5 text-meta">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-body text-ink">{c.title}</span><StatusBadge status={c.status} /></div>
                    <p className="text-ink-muted"><b className="num font-semibold text-ink">{money(c)}</b> · {c.amount_kind}{c.quantity ? ` · ${c.quantity} ${c.unit}` : ""} · {t.amountDate} {c.amount_date}</p>
                    <p className="text-ink-subtle">{t.source}: {c.buyer}{c.comuna ? `, ${c.comuna}` : ""} · {t.published} {c.source_date} · <Link url={c.url} /></p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label={t.nearbyTitle(data.nearby.length)}>
            <h4 className="text-body font-semibold text-ink">{t.nearbyTitle(data.nearby.length)}</h4>
            {data.nearby.length === 0 ? <p className="text-meta text-ink-muted">{t.nearbyEmpty}</p> : (
              <ul className="mt-1 divide-y divide-line border-y border-line">
                {data.nearby.map((n) => (
                  <li key={n.id} className="py-1.5 text-meta">
                    <p className="text-body text-ink">{n.name}</p>
                    <p className="text-ink-subtle">{n.comuna} · {n.typology}</p>
                    {[...n.events.map((e) => ({ k: `e${e.date}${e.url}`, text: `${e.date} · ${e.description}`, url: e.url, status: e.status })),
                      ...n.reported_effects.map((e) => ({ k: `r${e.url}${e.description}`, text: e.description, url: e.url, status: e.status }))].map((x) => (
                      <p key={x.k} className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-ink-muted"><span>{x.text}</span><StatusBadge status={x.status} /><Link url={x.url} /></p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
