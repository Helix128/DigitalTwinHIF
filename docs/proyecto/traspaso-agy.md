# Traspaso de jefatura · Claude Code → AGY

Fecha: 2026-12-06 · Rama: `overhaul-v3-remus` (sin mergear a `main`) · Corte anterior: AGY → Claude Code el 2026-12-05 23:31 (`agent-comms/HANDOFF-CLAUDE-JEFE.md`, local y gitignored).

Este documento resume todo lo conversado e implementado bajo la jefatura de Claude Code, para que AGY continúe sin perder contexto. Las reglas de [AGENTS.md](../../AGENTS.md) siguen vigentes y tienen prioridad.

---

## 1. Reglas que no se negocian

1. **Clean Architecture.** La Regla de Dependencia de `AGENTS.md` aplica a `domain/`, `application/`, `infrastructure/` e `interfaces/`. Después de cualquier cambio en backend corre `cd backend && uv run pytest`, que incluye `tests/test_architecture_boundaries.py`. El I/O de disco y red va en `infrastructure/`; por ejemplo, el inspector de admin está en `infrastructure/admin/inspector.py`.
2. **Evidencia.** Cada cifra lleva su etiqueta (`observado`, `publicado`, `estimado` o `supuesto`) con fecha, unidad, alcance y URL. Base y Propuesta se comparan siempre con los mismos viajes (`completados + pendientes == solicitados`). Una cita `publicado` exige el texto o la cifra exacta en la página fuente.
3. **IA acotada.** Inkling (`inkling-2-mini`) redacta texto, propone zonas y supuestos (con confirmación humana) y conduce el agente de datos. Mistral solo hace OCR de PDF. Ninguna IA calcula métricas viales ni financieras: las calculan el simulador, el optimizador y el módulo financiero.
4. **Secretos.** Las claves viven en el `.env` de la raíz y nunca se imprimen ni se commitean; esto incluye `ADMIN_TOKEN`. A servicios externos se les envía un User-Agent genérico, sin datos personales.
5. **No commitear:**
   - `.env`
   - `agent-comms/`
   - `cases/cache/` (los dos `*_croma.json` aparecen modificados por pruebas en vivo; revisa con `git diff cases/cache/` antes de decidir)
   - `.impeccable/review/`
   - `frontend/tsconfig.tsbuildinfo`
   - `backend/data/osm/` (el extracto `.pbf` y el índice)
   - `doxio.txt`
6. **`cases/**` es de solo lectura** para los agentes. `cases/cache/` nunca se purga desde admin.
7. **Push solo con aprobación explícita del usuario,** cada vez.
8. **MapLibre (no romper):**
   - En `ScenarioMap.tsx`, conservar `setWorkerUrl(maplibreWorkerUrl)` y el contenedor con `position:absolute; inset:0`.
   - Mantener el fallback offline `LOCAL_STYLE`.
9. **Restricciones del smoke** (`scripts/smoke_browser.mjs`, abre `/mesa`). La mesa debe tener:
   - exactamente 1 combobox;
   - el nombre del caso visible una sola vez;
   - 2 `role="status"` con "✓ cuadra";
   - los botones "Simular propuesta por defecto", "Exportar Executive Brief" y ".md";
   - `[aria-label="Demora en horas-persona"]`;
   - todos los canvas con tamaño mayor que 0;
   - 0 errores en consola.

## 2. Cómo verificar

```bash
./remus.sh                       # arranque local (Windows: remus.cmd). Ver §6
cd backend && uv run pytest      # 208 passed al cierre de este traspaso
cd frontend && npx tsc -b && pnpm build
./scripts/verify_e2e.sh          # backend + uvicorn real + build + smoke HTTP
node scripts/smoke_browser.mjs   # Playwright + /usr/bin/chromium, 3 casos
```

## 3. Historial de la rama `overhaul-v3-remus`

| Commit | Qué entró |
|---|---|
| `f78da1b` | Optimizador semafórico sin traslado de colas, rama de Rodolfo: `POST /api/simulate/optimize`. |
| `0d7f378` | Overhaul v3. Mesa de trabajo con el mapa como protagonista y layout Tarea / Escenario / Respuesta, sin láminas. Flujo continuo con colas interpoladas. Proyectos (plantillas, demos y propios) y onboarding. Documentos oficiales con citas por página. Cobertura de redes. Geocoder Nominatim. Marca Remus, impulsado por Karp. |
| `0dccefb` | Merge de `origin/rodoxio`. |
| `53f8510` | Zonas bajo demanda desde OSM/Overpass con caché y vencimiento; se bloquean fuera de Chile. Inkling decide el radio, interpreta la intención (catálogo de 30 tipos de proyecto) y calibra supuestos con confirmación humana. Agente de datos con herramientas en lista blanca: Croma, OSM y documentos de 71 organismos. |
| `99234cf` | En la UI: optimizador ("Buscar el mejor plan de semáforos"), agente de evidencia ("Buscar evidencia con Inkling", con traza) y "Explícamelo simple". |
| `05104b5` | Índice OSM local (SQLite + R*Tree desde el extracto Geofabrik Chile); Overpass queda solo de respaldo. Arreglos de la revisión independiente: citas exactas, cupo de IA por IP, `max_length`, tope de PDF, CORS localhost. |
| `73b4cdf` | Sitemap: landing, Mis proyectos, mesa en `/mesa` y administración con token. Cuotas Croma atómicas. |
| `3538567` | Scripts de arranque local cross-platform. |
| *(este corte)* | Cuotas Croma según el plan (pagado por defecto), saldo de créditos en admin y este documento. |

Estado git: `overhaul-v3-remus` va 2 commits por delante de `origin` más el commit de este corte. **Nada de eso está pusheado.** `main` sigue en `0b2afaa`. Merge a `main`: pendiente, decide el usuario.

Planes y razonamiento en `docs/planes/`: [overhaul-v3-layout-ia.md](../planes/overhaul-v3-layout-ia.md), [overhaul-v3-investigacion.md](../planes/overhaul-v3-investigacion.md), [sitemap-remus.md](../planes/sitemap-remus.md), [whitelist-organismos.md](../planes/whitelist-organismos.md) y [fuentes-actas.md](../planes/fuentes-actas.md).

## 4. Sitemap y producto actual

```
/                     Landing: qué es Remus, 3 pasos, "Probar una demo" / "Crear proyecto"
/proyectos            Mis proyectos: demos, propios, crear, actividad reciente (sin login)
/mesa?p=<id>          Mesa de trabajo. Sin ?p ⇒ primera demo. ?nuevo=1 abre el asistente
/admin                Pide ADMIN_TOKEN y redirige a /admin/resumen
/admin/resumen        KPIs: proyectos, demos, corridas, propuestas, zonas, paquetes, llamadas Croma 24 h
/admin/indice         Índice OSM: fecha del extracto, conteos, tamaño, botón reconstruir (subproceso)
/admin/datos          Cachés (zonas, Croma, evidencia, documentos) y purgas con confirmación
/admin/cuotas         Créditos de Croma, uso por endpoint (1 h / 24 h), cupo IA por minuto
/admin/tecnicos       Plantillas, supuestos por caso, configuración (sin claves)
/admin/memoria        Proyectos guardados (solo lectura)
/admin/almacenamiento Disco por carpeta y espacio libre
```

**Frontend**
- React 19, Vite 8 y Tailwind 4 con los tokens de `index.css`.
- Router propio en `frontend/src/application/router.ts` (History API, sin dependencias nuevas).
- `App.tsx` es el switch de rutas.
- `presentation/`: `landing/`, `user/`, `workspace/` (la mesa), `shell/AppShell.tsx` (barra común) y `admin/`.
- Contrato tipado del admin: `infrastructure/api/adminTypes.ts`. El token se guarda en `sessionStorage` (`remus.adminToken`).

**Backend admin**
- Rutas en `interfaces/http/routes_admin.py`, bajo el prefijo `/api/admin`.
- Header `X-Admin-Token`, comparado con `hmac.compare_digest`. Si `ADMIN_TOKEN` está vacío responde 503; si el token falta o no coincide, 401.
- El contrato completo está en [sitemap-remus.md §3.2](../planes/sitemap-remus.md).
- Las purgas validan con `resolve().is_relative_to(...)` y no siguen symlinks hacia fuera.
- La reconstrucción OSM corre en un subproceso (`osm_index_builder`). Su estado se pierde al reiniciar la API.

API completa: `http://localhost:8000/docs` con la API arriba.

## 5. Croma: créditos, cupos y cambio de este corte

**Hecho verificado** (2026-12-06, [docs.usecroma.com/rate-limits](https://docs.usecroma.com/rate-limits) y [/credits](https://docs.usecroma.com/credits)):
- Croma limita **por organización**, no por clave.
- El catálogo público (`api.croma.run/catalog`, campo `rate_limit`) muestra "100 requests / 24h" y topes por hora: web-search 100/h, extract y generate 60/h, research 10/h. **Esos topes son solo del plan gratis. En planes pagados el único límite son los créditos.**
- Costo: búsqueda en vivo 10 créditos, dataset 1 crédito. Las respuestas cacheadas (`X-Cache: HIT`) y las fallidas no gastan.
- Errores: 402 `billing_error` cuando se acaban los créditos; 429 con `Retry-After` cuando se supera un tope por hora.

El usuario tiene unos 20.000 créditos (plan pagado). Hasta `73b4cdf`, Remus aplicaba siempre los topes del plan gratis (90/24 h y topes por hora), lo que bloqueaba el uso real. Ahora:

| Variable `.env` | Defecto | Efecto |
|---|---|---|
| `CROMA_PLAN` | `paid` | `paid`: sin tope por hora; solo un freno de seguridad diario. `free`: topes del plan gratis con 10 % de margen (90/24 h; 90/h web-search; 54/h extract y generate; 9/h research). |
| `CROMA_DAILY_BUDGET_PER_ENDPOINT` | `300` | Freno local por endpoint en 24 h con plan pagado (300 búsquedas en vivo ≈ 3.000 créditos). `0` = sin tope. Protege los créditos de un agente en bucle. |

**Implementación**
- `application/data_agent.py`: `croma_limits(ep, plan, paid_daily)`. `CromaGateway(..., plan=, paid_daily=)` reserva el cupo antes de llamar.
- `infrastructure/ai/tools/croma_cache.py`:
  - `try_reserve` es atómico con `flock` y acepta `per_day=None`.
  - `record_credits()` guarda el saldo que Croma informa en `X-RateLimit-*` (solo cuando `RateLimit-Policy` es `credits`) en `_counters/credits.json`.
- `croma_transport.py`: callback `on_headers`, mensaje claro para 402 y `Retry-After` en 429.
- Admin → Cuotas muestra los créditos restantes, la fecha de renovación y el plan.
- Cada corrida del agente sigue limitada a 3 llamadas por endpoint (`MAX_CROMA_PER_ENDPOINT`) y las respuestas se cachean 7 días.

Pendiente opcional: leer `X-Cache` para no contar los HIT de Croma en el freno diario. Hoy los HIT de nuestra caché local no cuentan, pero un HIT del lado de Croma sí cuenta.

## 6. Arranque local (scripts nuevos)

- **Linux/macOS:** `./remus.sh` (`--no-open` para no abrir el navegador).
- **Windows:** doble clic en `remus.cmd`, que llama a `remus.ps1` (`-NoOpen`).
- **Qué hacen:**
  - Verifican que estén uv y Node 20+.
  - Crean `.env` desde `.env.example` y generan `ADMIN_TOKEN` si falta, sin imprimirlo.
  - Liberan los puertos 8000 y 5173 si los ocupa un Remus anterior. Si es otro programa, avisan y no lo tocan.
  - Instalan dependencias: `uv sync --extra dev --extra osm` y `pnpm install` si cambió el lockfile.
  - Levantan uvicorn (`--reload --reload-dir src`) y Vite (`--strictPort`). Ctrl+C detiene todo.
- **Causa del fallo original ("no me deja prenderlo local"):** un uvicorn viejo ocupaba el puerto 8000.
- **Verificación:**
  - `remus.sh`: probado de punta a punta en Linux.
  - `remus.ps1`: **solo revisado sintácticamente con pwsh 7.5; nunca ejecutado en Windows.** Primer pendiente si alguien del equipo usa Windows.
- `.gitattributes` fuerza LF en `.sh` y CRLF en `.ps1` y `.cmd`.

## 7. Pendientes y riesgos conocidos

1. **Push y merge:** hay 3 commits sin push en `overhaul-v3-remus` y falta mergear la rama a `main`. Ambos requieren aprobación del usuario.
2. Probar `remus.ps1` en Windows real.
3. `cases/cache/*_croma.json` modificados en el working tree: decidir si revertir (`git checkout cases/cache/`) o validar con `scripts/audit_evidence.py`.
4. **No probado en navegador:**
   - el caso infactible del optimizador en la UI;
   - la ruta real de OCR con Mistral;
   - el onboarding a 390 px;
   - `<option label>` de las demos en Firefox.
5. Los ids del catálogo de tipos de proyecto están duplicados entre `backend/.../application/intent.py` y `frontend/src/application/projectTypes.ts`. Conviene unificarlos con un endpoint o un archivo compartido.
6. La capa de cobertura de Red Movilidad no se dibuja en el mapa.
7. Para que funcione el botón "Reconstruir" del índice OSM hace falta `osmium` (extra `osm`) y el extracto en `backend/data/osm/chile-latest.osm.pbf`. `verify_e2e.sh` solo instala `--extra dev`; `remus.sh` sí instala el extra `osm`.
8. Sin cuentas de usuario. Fuera de alcance por ahora: editar valores técnicos desde la UI y borrar proyectos desde admin.
9. Ruff tiene errores de estilo antiguos (unos 99 en `src` y `tests`, sobre todo UP017 e I001). No bloquean nada; si se limpian, que sea en un commit aparte.

## 8. Preferencias del usuario

- Con el usuario: español, breve y directo. Los planes se escriben en `.md` (`docs/planes/`) antes de implementar.
- Enjambres de subagentes: como máximo 5 Haiku y 3 Sonnet a la vez.
- Revisiones de UI con impeccable: `sh /home/usuario/.claude/skills/impeccable/scripts/impeccable` (con `sh`, el script no es ejecutable).
- Verificación del usuario: `./scripts/verify_e2e.sh` y `node scripts/smoke_browser.mjs`.
