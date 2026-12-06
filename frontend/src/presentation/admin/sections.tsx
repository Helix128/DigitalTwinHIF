import { useEffect, useState } from "react";
import { Link } from "../../application/router";
import { adminApi } from "../../infrastructure/api/admin";
import type { AdminData, PurgeKind } from "../../infrastructure/api/adminTypes";
import { fmtDate, humanBytes, num } from "./format";
import { Badge, Card, Loadable, Meter, Section, StateBadge, Table, useLoad } from "./ui";

export const SECTION_IDS = ["resumen", "indice", "datos", "cuotas", "tecnicos", "memoria", "almacenamiento"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
type P = { onAuthLost: () => void };

export function Sections({ id, onAuthLost }: { id: SectionId } & P) {
  switch (id) {
    case "indice": return <Indice onAuthLost={onAuthLost} />;
    case "datos": return <Datos onAuthLost={onAuthLost} />;
    case "cuotas": return <Cuotas onAuthLost={onAuthLost} />;
    case "tecnicos": return <Tecnicos onAuthLost={onAuthLost} />;
    case "memoria": return <Memoria onAuthLost={onAuthLost} />;
    case "almacenamiento": return <Almacenamiento onAuthLost={onAuthLost} />;
    default: return <Resumen onAuthLost={onAuthLost} />;
  }
}

function Resumen({ onAuthLost }: P) {
  const s = useLoad(adminApi.overview, onAuthLost);
  return (
    <Section title="Resumen" hint="Cuánto contiene el sistema ahora mismo.">
      <Loadable state={s}>{(d) => {
        const k = d.kpis;
        const tiles: [string, number][] = [["Proyectos", k.proyectos], ["Demos", k.demos], ["Corridas", k.corridas], ["Propuestas", k.propuestas], ["Zonas", k.zonas], ["Paquetes de evidencia", k.paquetes_evidencia], ["Consultas Croma (24 h)", k.llamadas_croma_24h], ["Documentos", k.documentos]];
        return (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {tiles.map(([l, v]) => <Card key={l}><p className="text-2xl font-semibold tabular-nums">{num(v)}</p><p className="text-body text-ink-muted">{l}</p></Card>)}
            </div>
            <Card>
              <p className="text-body">Índice de calles: {d.osm.disponible ? <>disponible, datos al {fmtDate(d.osm.fecha_datos)}</> : <span className="text-negative">no disponible</span>}.</p>
              <p className="text-body">Almacenamiento total usado: <strong>{humanBytes(d.storage_total_bytes)}</strong>.</p>
            </Card>
          </>
        );
      }}</Loadable>
    </Section>
  );
}

const COUNT_LABELS: [string, string][] = [["ways", "Vías"], ["signal", "Semáforos"], ["stop", "Paraderos"], ["amenity", "Equipamientos"], ["skipped", "Omitidas"]];

function Indice({ onAuthLost }: P) {
  const s = useLoad(adminApi.osm, onAuthLost);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const running = s.data?.reconstruccion.estado === "en_curso";
  const { reload } = s;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { void reload(); }, 3000);
    return () => clearInterval(t);
  }, [running, reload]);

  const rebuild = async () => {
    if (!window.confirm("Reconstruir el índice demora varios minutos y usa el extracto de OpenStreetMap ya descargado. NO descarga datos más nuevos. Mientras tanto la zona consultada puede responder más lento. ¿Continuar?")) return;
    setStarting(true); setErr(null);
    try { await adminApi.rebuildOsm(); await reload(); }
    catch (e) { const x = e as { status?: number; message: string }; if (x.status === 401) onAuthLost(); else setErr(x.message); }
    finally { setStarting(false); }
  };

  return (
    <Section title="Índice de calles (OSM local)" hint="Copia local de calles, semáforos y paraderos de OpenStreetMap que usa el sistema para armar zonas sin conexión.">
      <Loadable state={s}>{(d) => {
        const reason = !d.extracto.existe ? "Falta el archivo de extracto descargado." : !d.osmium_instalado ? "Falta instalar osmium en el servidor." : null;
        const r = d.reconstruccion;
        const counts = d.meta?.counts ?? {};
        return (
          <>
            <Card>
              <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-2">
                <dt className="text-ink-muted">Disponible</dt><dd>{d.disponible ? "Sí" : "No"}</dd>
                <dt className="text-ink-muted">Fecha del extracto</dt><dd>{fmtDate(d.meta?.data_timestamp, true)}</dd>
                <dt className="text-ink-muted">Índice construido</dt><dd>{fmtDate(d.meta?.built_at, true)}</dd>
                <dt className="text-ink-muted">Tamaño del índice</dt><dd>{humanBytes(d.tamano_bytes)}</dd>
                <dt className="text-ink-muted">Extracto descargado</dt><dd>{d.extracto.existe ? humanBytes(d.extracto.tamano_bytes) : "No existe"}</dd>
                <dt className="text-ink-muted">osmium instalado</dt><dd>{d.osmium_instalado ? "Sí" : "No"}</dd>
              </dl>
            </Card>
            <Card title="Elementos indexados">
              <Table head={[{ label: "Tipo" }, { label: "Cantidad", num: true }]} rows={COUNT_LABELS.filter(([k]) => counts[k] !== undefined).map(([k, l]) => [l, num(counts[k])])} empty="Sin conteos disponibles." />
            </Card>
            <Card title="Reconstrucción">
              {running && <p className="mb-2 text-body">En curso desde {fmtDate(r.inicio, true)}{r.mensaje ? `: ${r.mensaje}` : "…"} Se actualiza solo cada 3 segundos.</p>}
              {r.estado === "ok" && <p className="mb-2 text-body text-positive">Terminó {fmtDate(r.fin, true)}.</p>}
              {r.estado === "error" && <p className="mb-2 text-body text-negative">Falló: {r.mensaje ?? "error sin detalle"}</p>}
              {err && <p className="mb-2 text-body text-negative">{err}</p>}
              <button type="button" className="btn btn-primary" onClick={rebuild} disabled={!!reason || running || starting} aria-busy={running || starting}>{running ? "Reconstruyendo…" : "Reconstruir índice"}</button>
              {reason && <p className="mt-2 text-body text-ink-muted">{reason}</p>}
              <p className="mt-2 text-meta text-ink-subtle">Usa el extracto ya descargado; no baja datos más nuevos.</p>
            </Card>
          </>
        );
      }}</Loadable>
    </Section>
  );
}

const PURGES: { kind: PurgeKind; label: string; lose: string }[] = [
  { kind: "zonas_vencidas", label: "Borrar zonas vencidas", lose: "las zonas cuya vigencia expiró" },
  { kind: "zonas", label: "Borrar todas las zonas", lose: "todas las zonas guardadas" },
  { kind: "croma", label: "Borrar caché Croma", lose: "las respuestas de Croma guardadas (no cambia las cuotas)" },
  { kind: "evidencia", label: "Borrar paquetes de evidencia", lose: "los paquetes de evidencia generados" },
];

function Datos({ onAuthLost }: P) {
  const s = useLoad(adminApi.data, onAuthLost);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<PurgeKind | null>(null);
  const purge = async (p: (typeof PURGES)[number]) => {
    if (!window.confirm(`Se borrarán ${p.lose}. Se pueden volver a generar, pero tomará tiempo y, en el caso de Croma, consultas. Los proyectos y casos no se tocan. ¿Continuar?`)) return;
    setBusy(p.kind); setMsg(null);
    try { const r = await adminApi.purge(p.kind); setMsg(`Se borraron ${num(r.borrados)} archivos (${humanBytes(r.bytes)})`); await s.reload(); }
    catch (e) { const x = e as { status?: number; message: string }; if (x.status === 401) onAuthLost(); else setMsg(x.message); }
    finally { setBusy(null); }
  };
  return (
    <Section title="Datos y cachés" hint="Información guardada para ir más rápido. Todo esto se puede regenerar; borrarlo libera espacio.">
      <Loadable<AdminData> state={s}>{(d) => (
        <>
          <Card title="Zonas">
            <Table head={[{ label: "Nombre" }, { label: "Fecha" }, { label: "Estado" }, { label: "Tamaño", num: true }]}
              rows={d.zonas.map((z) => [z.nombre, fmtDate(z.fecha), z.vencida ? <Badge tone="warning">vencida</Badge> : <Badge tone="positive">vigente</Badge>, humanBytes(z.bytes)])} empty="No hay zonas guardadas." />
          </Card>
          <Card title="Caché de Croma por endpoint">
            <Table head={[{ label: "Endpoint" }, { label: "Entradas", num: true }, { label: "Tamaño", num: true }]} rows={d.croma.map((c) => [c.endpoint, num(c.entradas), humanBytes(c.bytes)])} empty="Caché vacía." />
          </Card>
          <Card title="Paquetes de evidencia">
            <Table head={[{ label: "Proyecto" }, { label: "Fecha" }, { label: "Ítems", num: true }, { label: "Tamaño", num: true }]} rows={d.evidencia.map((e) => [e.proyecto ?? e.id, fmtDate(e.fecha), num(e.items), humanBytes(e.bytes)])} empty="No hay paquetes." />
          </Card>
          <Card title="Documentos"><p className="text-body">{num(d.documentos.archivos)} archivos, {humanBytes(d.documentos.bytes)}. Se muestran solo como resumen; no se pueden borrar desde aquí.</p></Card>
          <Card title="Limpiar">
            <div className="flex flex-wrap gap-2">
              {PURGES.map((p) => <button key={p.kind} type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} aria-busy={busy === p.kind} onClick={() => purge(p)}>{p.label}</button>)}
            </div>
            {msg && <p className="mt-3 text-body">{msg}</p>}
          </Card>
        </>
      )}</Loadable>
    </Section>
  );
}

function Cuotas({ onAuthLost }: P) {
  const s = useLoad(adminApi.quotas, onAuthLost);
  const cell = (n: number, max: number | null, label: string) => (
    <div className="min-w-32">
      <p className={`text-body tabular-nums ${max && n / max >= 0.8 ? "font-semibold text-negative" : ""}`}>{num(n)}{max !== null ? ` de ${num(max)}` : " (sin tope)"}</p>
      {max !== null && <Meter value={n} max={max} label={label} />}
    </div>
  );
  return (
    <Section title="Cuotas" hint="Cuántas consultas a servicios externos se han usado. En rojo desde el 80 % del tope.">
      <Loadable state={s}>{(d) => (
        <>
          <Card><p className="text-body">Límite de IA: <strong>{num(d.ia.por_minuto)}</strong> solicitudes por minuto.</p></Card>
          <Card title="Créditos de Croma">
            {d.creditos ? (
              <div className="max-w-md">
                <p className="text-body tabular-nums">Quedan <strong>{num(d.creditos.restantes)}</strong> de {num(d.creditos.limite)} créditos este período{d.creditos.reinicio ? ` (se renuevan el ${fmtDate(d.creditos.reinicio)})` : ""}.</p>
                <Meter value={d.creditos.limite - d.creditos.restantes} max={d.creditos.limite} label="Créditos de Croma usados" />
                <p className="mt-2 text-meta text-ink-subtle">Dato informado por Croma en la última consulta en vivo ({fmtDate(new Date(d.creditos.visto * 1000).toISOString(), true)}).</p>
              </div>
            ) : <p className="text-body text-ink-subtle">Aún no hay saldo: aparece después de la primera consulta en vivo a Croma.</p>}
          </Card>
          <Card title="Croma por servicio">
            <Table head={[{ label: "Endpoint" }, { label: "Última hora" }, { label: "Últimas 24 h" }]}
              rows={d.croma.map((c) => [c.endpoint, cell(c.hora, c.tope_hora, `${c.endpoint}, última hora`), cell(c.dia, c.tope_dia, `${c.endpoint}, últimas 24 horas`)])} empty="Aún no hay consultas registradas." />
            <p className="mt-3 text-meta text-ink-subtle">{d.croma_plan === "gratis"
              ? "Plan gratis: Croma permite 100 consultas cada 24 h por servicio (y topes por hora en búsqueda, extracción e investigación); Remus se detiene al 90 % para dejar margen."
              : "Plan pagado: Croma solo limita por créditos. El tope diario es un freno de seguridad de Remus (CROMA_DAILY_BUDGET_PER_ENDPOINT en .env; 0 = sin tope)."}</p>
          </Card>
        </>
      )}</Loadable>
    </Section>
  );
}

function Fuente({ v }: { v?: string | null }) {
  if (!v) return <span className="text-ink-subtle">—</span>;
  return /^https?:\/\//.test(v) ? <a href={v} target="_blank" rel="noreferrer" className="break-all text-accent underline">{v}</a> : <>{v}</>;
}
const show = (v: unknown) => typeof v === "object" && v !== null ? JSON.stringify(v) : String(v ?? "—");

function Tecnicos({ onAuthLost }: P) {
  const s = useLoad(adminApi.technical, onAuthLost);
  return (
    <Section title="Valores técnicos" hint="Plantillas, supuestos de cada caso y configuración activa. Solo lectura.">
      <Loadable state={s}>{(d) => (
        <>
          <Card title="Plantillas"><Table head={[{ label: "Nombre" }, { label: "Descripción" }, { label: "Caso base" }]} rows={d.plantillas.map((p) => [p.name, p.description, p.base_case_id])} empty="Sin plantillas." /></Card>
          <Card title="Supuestos por caso">
            <div className="space-y-2">
              {d.casos.map((c) => (
                <details key={c.id} className="rounded-control border border-line p-2">
                  <summary className="cursor-pointer text-body font-medium">{c.nombre} <span className="text-ink-subtle">({c.supuestos.length})</span></summary>
                  <div className="mt-2"><Table head={[{ label: "Clave" }, { label: "Valor" }, { label: "Unidad" }, { label: "Estado" }, { label: "Fuente" }]}
                    rows={c.supuestos.map((a) => [a.clave, show(a.valor), a.unidad ?? "—", <StateBadge key="s" estado={a.estado} />, <Fuente key="f" v={a.fuente} />])} empty="Sin supuestos." /></div>
                </details>
              ))}
            </div>
          </Card>
          <Card title="Configuración"><Table head={[{ label: "Clave" }, { label: "Valor" }]} rows={Object.entries(d.config).map(([k, v]) => [k, String(v)])} /></Card>
        </>
      )}</Loadable>
    </Section>
  );
}

function Memoria({ onAuthLost }: P) {
  const s = useLoad(adminApi.memory, onAuthLost);
  return (
    <Section title="Memoria" hint="Proyectos guardados y lo que acumulan. Solo lectura.">
      <Loadable state={s}>{(d) => (
        <Card><Table head={[{ label: "Nombre" }, { label: "Tipo" }, { label: "Creado" }, { label: "Actualizado" }, { label: "Corridas", num: true }, { label: "Propuestas", num: true }, { label: "Supuestos ajustados", num: true }, { label: "Tamaño", num: true }, { label: "" }]}
          rows={d.proyectos.map((p) => [p.nombre, p.tipo ?? "—", fmtDate(p.creado), fmtDate(p.actualizado), num(p.corridas), num(p.propuestas), num(p.supuestos_ajustados), humanBytes(p.bytes), <Link key="l" to={`/mesa?p=${encodeURIComponent(p.id)}`} className="text-accent underline">Abrir</Link>])} empty="No hay proyectos guardados." /></Card>
      )}</Loadable>
    </Section>
  );
}

function Almacenamiento({ onAuthLost }: P) {
  const s = useLoad(adminApi.storage, onAuthLost);
  return (
    <Section title="Almacenamiento" hint="Espacio que ocupa cada carpeta del servidor y cuánto disco queda.">
      <Loadable state={s}>{(d) => {
        const usado = d.disco.total - d.disco.libre;
        return (
          <>
            <Card title="Disco">
              <p className="mb-2 text-body">{humanBytes(d.disco.libre)} libres de {humanBytes(d.disco.total)} ({humanBytes(usado)} en uso).</p>
              <Meter value={usado} max={d.disco.total} label="Disco usado" />
            </Card>
            <Card title="Carpetas"><Table head={[{ label: "Carpeta" }, { label: "Ruta" }, { label: "Tamaño", num: true }, { label: "Archivos", num: true }]} rows={d.carpetas.map((c) => [c.nombre, <code key="r" className="break-all text-meta">{c.ruta}</code>, humanBytes(c.bytes), num(c.archivos)])} /></Card>
          </>
        );
      }}</Loadable>
    </Section>
  );
}
