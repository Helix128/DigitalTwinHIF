# Plan — Sitemap coherente de Remus (landing · usuario · administración) + cuotas Croma

Fecha: 2026-12-06 · Rama: `overhaul-v3-remus`

## 1. Decisiones (confirmadas por el usuario)

| Tema | Decisión |
|---|---|
| Página de usuario | Sin login. Un usuario local: "Mis proyectos". Cuentas quedan para después. |
| Protección admin | `ADMIN_TOKEN` en `.env`. Vacío ⇒ admin deshabilitado (503). Header `X-Admin-Token`, comparación `hmac.compare_digest`. El frontend guarda el token en `sessionStorage`. |
| Landing | Producto + entrada directa: qué es Remus en una frase, vista visual, 3 pasos, botones "Probar una demo" y "Crear proyecto". |
| Croma | Cupo por hora y por 24 h, ventana móvil, reserva atómica (también entre procesos). Visible en Admin → Cuotas. |

## 2. Sitemap

```
/                     Landing (pública)
/proyectos            Página de usuario: demos, mis proyectos, crear, actividad reciente
/mesa?p=<id>          Mesa de trabajo (la App actual). Sin ?p ⇒ primera demo (comportamiento actual)
/admin                Administración (pide token) → redirige a /admin/resumen
/admin/resumen        KPIs del sistema
/admin/indice         Índice OSM local: fecha del extracto, conteos, tamaño, reconstruir
/admin/datos          Cachés: zonas, respuestas Croma, paquetes de evidencia, documentos; purgar
/admin/cuotas         Cuotas: IA por minuto, Croma por endpoint (1 h / 24 h)
/admin/tecnicos       Valores técnicos: plantillas, supuestos por caso, configuración de modelos/TTL/cupos
/admin/memoria        Proyectos guardados (corridas, propuestas, supuestos ajustados), solo lectura
/admin/almacenamiento Uso de disco por carpeta + espacio libre
```

- Router propio mínimo (History API, sin dependencia nueva): `frontend/src/application/router.ts` con `useRoute()`, `navigate(path)`, `<Link>`.
- Barra superior común (`AppShell`): marca Remus → `/`, enlaces "Proyectos", "Mesa de trabajo", "Administración". La mesa conserva su header actual (combobox) dentro del shell sin duplicar el combobox.
- `vite preview` ya sirve `index.html` en rutas desconocidas (appType spa).
- Smoke: `page.goto(preview + "/mesa")`. La landing y /proyectos no tienen combobox; la mesa mantiene exactamente 1 combobox y todas las restricciones del smoke.

## 3. Backend

### 3.1 Cuotas Croma (`infrastructure/ai/tools/croma_cache.py`, `application/data_agent.py`)
- Puerto `CromaCacheStorePort`: reemplazar `daily_count`/`increment` por
  - `try_reserve(endpoint, per_hour, per_day) -> str | None` (None = reservado; str = motivo del rechazo), atómico con `fcntl.flock` sobre `_counters/usage.lock` + lock de hilo.
  - `usage(endpoint) -> tuple[int, int]` (últimos 60 min, últimas 24 h) y `usage_all() -> dict[str, tuple[int,int]]`.
- Almacenamiento: `_counters/usage.json` = `{endpoint: [timestamps]}` podado a 24 h.
- ~~Límites del catálogo público (`rate_limit`) aplicados siempre~~ → **corregido**: según [docs.usecroma.com/rate-limits](https://docs.usecroma.com/rate-limits) esos topes (100/24 h por endpoint; 100/h web-search, 60/h extract/generate, 10/h research) son **solo del plan gratis**; en planes pagados el único límite son los créditos. Ahora `croma_limits(ep, plan, paid_daily)`: `CROMA_PLAN=paid` (defecto) ⇒ sin tope horario y freno de seguridad `CROMA_DAILY_BUDGET_PER_ENDPOINT` (defecto 300/24 h, 0 = sin tope); `CROMA_PLAN=free` ⇒ topes del plan gratis con margen 10 %. Saldo de créditos leído de los headers `X-RateLimit-*` (si `RateLimit-Policy` es `credits`) y mostrado en Admin → Cuotas; 402 ⇒ mensaje "sin créditos".
- Migración: al primer uso, si no existe `usage.json`, sembrar con los conteos de `_counters/{hoy}.json` (como timestamps del momento de carga) para no reiniciar el cupo del día.
- Ruta de la caché del agente: `croma_agent_cache_dir` (`backend/data/croma_cache`). `croma_cache_dir` (`cases/cache`) es de solo lectura y jamás se purga.
- La reserva ocurre antes de llamar (si falla la llamada, la reserva queda: conservador).

### 3.2 Rutas admin (`interfaces/http/routes_admin.py`, prefijo `/api/admin`, `Depends(require_admin)`)
Inspección de disco en `infrastructure/admin/inspector.py` (I/O fuera de application).

| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/check` | `{ok:true}` |
| GET | `/overview` | `{kpis:{proyectos, demos, corridas, propuestas, zonas, paquetes_evidencia, llamadas_croma_24h, documentos}, osm:{disponible, fecha_datos}, storage_total_bytes}` |
| GET | `/osm` | `{disponible, ruta, tamano_bytes, meta:{source,data_timestamp,built_at,counts,bounds}, extracto:{existe, ruta, tamano_bytes}, osmium_instalado, reconstruccion:{estado:"inactivo"\|"en_curso"\|"ok"\|"error", inicio, fin, mensaje}}` |
| POST | `/osm/rebuild` | 202; hilo en segundo plano; 409 si ya corre; 400 si falta extracto u osmium |
| GET | `/data` | `{zonas:[{id,nombre,fecha,vencida,bytes}], croma:[{endpoint,entradas,bytes}], evidencia:[{id,proyecto,fecha,items,bytes}], documentos:{archivos,bytes}}` |
| DELETE | `/data/{tipo}` | tipo ∈ `zonas_vencidas\|zonas\|croma\|evidencia`; devuelve `{borrados, bytes}`. Nunca borra contadores ni proyectos ni `cases/**`. |
| GET | `/quotas` | `{ia:{por_minuto}, croma:[{endpoint, hora, dia, tope_hora, tope_dia}]}` |
| GET | `/technical` | `{plantillas, casos:[{id, nombre, supuestos:[...]}], config:{llm_provider, inkling_model, mistral_model, mistral_ocr_model, area_cache_ttl_days, croma_ttl_dias, croma_por_endpoint_por_corrida, ai_rate_limit_per_min}}` (sin claves) |
| GET | `/memory` | `{proyectos:[{id,nombre,tipo,creado,actualizado,corridas,propuestas,supuestos_ajustados,bytes}]}` |
| GET | `/storage` | `{carpetas:[{nombre,ruta,bytes,archivos}], disco:{total,libre}}` |

- Purgas: cada ruta borrada se valida con `resolve().is_relative_to(<carpeta propia>)`; test que prueba que `cases/**` queda intacto.
- Reconstrucción OSM: **subproceso** `sys.executable -m digital_twin.infrastructure.areas.osm_index_builder <pbf> <out>` (no hilo: el GIL congelaría la API). Nuevo setting `osm_extract_path` (`backend/data/osm/chile-latest.osm.pbf`). `LocalOsmIndex.meta()` invalida su caché cuando cambia el mtime del archivo.
- `require_admin`: 503 si `ADMIN_TOKEN` vacío; 401 si falta/no coincide.
- Tests: token ausente/incorrecto/correcto, purga solo dentro de su carpeta, cuotas (ventana hora/día, rechazo, persistencia entre instancias).

## 4. Frontend

- `application/router.ts` (router), `presentation/shell/AppShell.tsx` (nav), `presentation/landing/LandingPage.tsx`, `presentation/user/ProjectsPage.tsx`, `presentation/workspace/Workspace.tsx` (App actual movida), `App.tsx` = switch de rutas.
- Contrato tipado previo: `infrastructure/api/adminTypes.ts`; router listo antes del enjambre.
- `/mesa?p=<id>`: `useAppState` acepta id inicial (demo ⇒ `base_case_id`, proyecto propio ⇒ `id`).
- El shell no agrega `<select>`, ni `role="status"`, ni el nombre del caso.
- `presentation/admin/AdminPage.tsx` + `infrastructure/api/admin.ts`: login de token, navegación lateral por sección, tablas simples, botones de purga con confirmación, estado de reconstrucción con sondeo cada 3 s mientras corre.
- Lenguaje para no técnicos; tokens de diseño existentes (`index.css`); sin dependencias nuevas.

## 5. Ejecución (enjambre ≤3 Sonnet)

1. Sonnet A: backend (3.1 + 3.2 + tests).
2. Sonnet B: router, shell, landing, página de usuario, mesa en `/mesa`, smoke.
3. Sonnet C: página admin contra el contrato §3.2.
4. Yo: integración, `uv run pytest`, `tsc`, build, smoke, `verify_e2e.sh`, commit. Preguntar antes de push.

## 6. Fuera de alcance
Cuentas de usuario, edición de valores técnicos desde la UI, borrado de proyectos desde admin.
