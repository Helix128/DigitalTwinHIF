#!/usr/bin/env bash
# Arranca Remus en local (Linux / macOS): API en :8000 y web en :5173.
# Uso: ./remus.sh            (abre el navegador)
#      ./remus.sh --no-open  (no abre el navegador)
# Ctrl+C detiene todo.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
API_PORT=8000
WEB_PORT=5173
OPEN=1
[[ "${1:-}" == "--no-open" ]] && OPEN=0

say()  { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# 1. Herramientas
command -v uv >/dev/null || fail "Falta uv. Instálalo con: curl -LsSf https://astral.sh/uv/install.sh | sh"
command -v node >/dev/null || fail "Falta Node.js (20 o más). Instálalo desde https://nodejs.org"
command -v curl >/dev/null || fail "Falta curl (se usa para esperar a la API y la web). Instálalo con tu gestor de paquetes (apt/dnf/pacman/brew install curl)."
command -v lsof >/dev/null || command -v ss >/dev/null \
  || printf '\033[1;33m! Faltan lsof y ss: no se detectarán puertos ocupados (8000/5173).\033[0m\n' >&2
# Gestor único: pnpm (lockfile pnpm-lock.yaml; versión fijada en frontend/package.json).
if command -v pnpm >/dev/null; then PNPM=(pnpm)
elif command -v corepack >/dev/null; then PNPM=(corepack pnpm)
else fail "Falta pnpm. Instálalo con: corepack enable   (o https://pnpm.io/installation)"; fi

# 2. Configuración (.env en la raíz)
cd "$ROOT"
if [[ ! -f .env ]]; then
  cp .env.example .env
  say "Creé .env desde .env.example (agrega tus claves de API ahí cuando las tengas)."
fi
if ! grep -qE '^ADMIN_TOKEN=.+' .env; then
  token="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || true)"
  if grep -qE '^ADMIN_TOKEN=' .env; then
    sed -i.bak "s/^ADMIN_TOKEN=.*/ADMIN_TOKEN=$token/" .env && rm -f .env.bak
  else
    printf '\n# Token de la página /admin\nADMIN_TOKEN=%s\n' "$token" >> .env
  fi
  say "Generé un token de administración: está en .env (línea ADMIN_TOKEN)."
fi

# 3. Puertos: si los ocupa un Remus viejo, se detiene; si es otro programa, se avisa.
pids_on() {
  if command -v lsof >/dev/null; then lsof -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null || true
  elif command -v ss >/dev/null; then ss -ltnpH "sport = :$1" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u
  fi
}
free_port() {
  local port=$1 pid cmd
  for pid in $(pids_on "$port"); do
    cmd="$(ps -o command= -p "$pid" 2>/dev/null || true)"
    if [[ "$cmd" == *digital_twin.interfaces.http.app* || "$cmd" == *"$ROOT/backend/"* || "$cmd" == *"$ROOT/frontend"* ]]; then
      say "Detengo un Remus anterior que ocupaba el puerto $port (pid $pid)."
      kill "$pid" 2>/dev/null || true
    else
      fail "El puerto $port lo usa otro programa (pid $pid: ${cmd:0:80}). Ciérralo y vuelve a intentar."
    fi
  done
  for _ in $(seq 1 30); do [[ -z "$(pids_on "$port")" ]] && return 0; sleep 0.2; done
  fail "El puerto $port sigue ocupado."
}
free_port "$API_PORT"
free_port "$WEB_PORT"

# 4. Dependencias (rápido si ya están)
say "Preparando backend (Python)…"
(cd backend && { uv sync --extra dev --extra osm -q 2>/dev/null || uv sync --extra dev -q; })
if [[ ! -d frontend/node_modules ]] || [[ frontend/pnpm-lock.yaml -nt frontend/node_modules/.modules.yaml ]]; then
  say "Instalando dependencias web (solo la primera vez)…"
  (cd frontend && "${PNPM[@]}" install --frozen-lockfile)
fi

# 5. Arranque
pids=()
cleanup() {
  trap - INT TERM EXIT
  say "Deteniendo Remus…"
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT TERM

(cd backend && exec uv run uvicorn digital_twin.interfaces.http.app:create_app --factory \
  --host 127.0.0.1 --port "$API_PORT" --reload --reload-dir src) &
pids+=($!)

say "Esperando la API…"
for i in $(seq 1 120); do
  curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null 2>&1 && break
  kill -0 "${pids[0]}" 2>/dev/null || fail "La API no arrancó; revisa el error de arriba."
  sleep 0.5
  [[ $i == 120 ]] && fail "La API no respondió en 60 s."
done

(cd frontend && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$WEB_PORT" --strictPort) &
pids+=($!)

URL="http://localhost:$WEB_PORT"
for _ in $(seq 1 60); do curl -sf "$URL" >/dev/null 2>&1 && break; sleep 0.5; done
printf '\n\033[1;32m✓ Remus listo:\033[0m %s   (admin: %s/admin)   Ctrl+C para detener\n\n' "$URL" "$URL"
if [[ $OPEN == 1 ]]; then
  if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 || true
  elif command -v open >/dev/null; then open "$URL" || true; fi
fi

# Si uno de los dos se cae, se detiene todo.
while kill -0 "${pids[0]}" 2>/dev/null && kill -0 "${pids[1]}" 2>/dev/null; do sleep 1; done
fail "Un proceso de Remus terminó inesperadamente; revisa el error de arriba."
