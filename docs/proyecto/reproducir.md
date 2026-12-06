# Reproducir REMUS desde un checkout limpio

Requisitos: `git`, [uv](https://docs.astral.sh/uv/), Node.js 20+, pnpm (`corepack enable`; versión fijada en `frontend/package.json`) y `curl`.

## Pasos mínimos

```bash
git clone <url-del-repositorio> && cd DigitalTwinHIF
cp .env.example .env                      # opcional: sin claves todo cae a caché/fallbacks

# Backend
cd backend && uv sync --extra dev && uv run pytest && cd ..

# Frontend
cd frontend
pnpm install --frozen-lockfile
pnpm test                                 # vitest run
pnpm build                                # tsc + vite build (genera frontend/dist)
cd ..

# Todo junto (pytest, API real, build, tsc, vitest y smoke si hay navegador)
./scripts/verify_e2e.sh
```

`verify_e2e.sh` fuerza claves vacías y usa solo `cases/`, así que no necesita red ni credenciales. Su resumen final indica si el smoke se ejecutó o se omitió.

## Smoke de navegador

`scripts/smoke_browser.mjs` levanta API y `vite preview` temporales y recorre la UI con Playwright. Exige `frontend/dist` (corre `pnpm build` antes) y el entorno `uv` del backend ya sincronizado.

| Variable | Uso |
| --- | --- |
| `CHROMIUM_PATH` | Binario de Chromium/Chrome. Sin ella busca `chromium`, `chromium-browser`, `google-chrome` en `PATH`. |
| `PLAYWRIGHT_DIR` | Carpeta que contiene `node_modules/playwright`. Sin ella usa la raíz, `frontend/` y `NODE_PATH`. |

Playwright no es dependencia del repo. Instálalo fuera de git, por ejemplo:

```bash
mkdir -p ~/.cache/remus-playwright && (cd ~/.cache/remus-playwright && npm init -y && npm i playwright)
PLAYWRIGHT_DIR=~/.cache/remus-playwright CHROMIUM_PATH=/usr/bin/chromium node scripts/smoke_browser.mjs
```

Sin Chromium o Playwright imprime `smoke omitido: falta chromium/playwright` (salida 2) y `verify_e2e.sh` continúa sin fallar. `--check` solo comprueba disponibilidad.

## Qué no está en git

| Elemento | Qué pasa sin él |
| --- | --- |
| `.env` (claves `MISTRAL_API_KEY`, `CROMA_API_KEY`, `FIRECRAWL_API_KEY`) | Croma usa la caché versionada en `cases/cache` (`CROMA_FALLBACK_TO_CACHE=true`); Mistral y Firecrawl quedan desactivados; no se generan borradores ni catálogo en vivo. |
| `backend/data/osm/` (~400 MB: extracto `.osm.pbf` e índice SQLite) | Las capas OSM usan los GeoJSON ya versionados en `cases/`; no se pueden regenerar ni consultar obras fuera de ellos. |
| Extra `osm` (`uv sync --extra osm`, paquete `osmium`) | Solo hace falta para reconstruir el índice OSM; `remus.sh` lo intenta y sigue sin él. |

Las cifras mantienen su estatus (`observado`, `publicado`, `estimado`, `supuesto`) con o sin estos elementos.
