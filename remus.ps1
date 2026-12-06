# Arranca Remus en local (Windows): API en :8000 y web en :5173.
# Uso: doble clic en remus.cmd, o en PowerShell:  .\remus.ps1   (o .\remus.ps1 -NoOpen)
# Ctrl+C detiene todo.
param([switch]$NoOpen)
# Continue: en PowerShell 5.1, "Stop" aborta si un programa escribe en stderr; los errores se revisan con $LASTEXITCODE.
$ErrorActionPreference = "Continue"
$Root = $PSScriptRoot
$ApiPort = 8000
$WebPort = 5173

function Say($m)  { Write-Host "> $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "X $m" -ForegroundColor Red; exit 1 }

# 1. Herramientas
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
  Fail "Falta uv. Instalalo con: powershell -ExecutionPolicy ByPass -c `"irm https://astral.sh/uv/install.ps1 | iex`" y abre una terminal nueva."
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Fail "Falta Node.js (20 o mas). Instalalo con: winget install OpenJS.NodeJS.LTS y abre una terminal nueva."
}
if (Get-Command pnpm -ErrorAction SilentlyContinue) { $Pnpm = @("pnpm") }
elseif (Get-Command corepack -ErrorAction SilentlyContinue) { $Pnpm = @("corepack", "pnpm") }
else { $Pnpm = @("npx", "--yes", "pnpm@10") }

# 2. Configuracion (.env en la raiz)
Set-Location $Root
$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $Root ".env.example") $envFile
  Say "Cree .env desde .env.example (agrega tus claves de API ahi cuando las tengas)."
}
$lines = @(Get-Content $envFile)
if (-not ($lines | Where-Object { $_ -match '^ADMIN_TOKEN=.+' })) {
  $chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $token = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
  if ($lines | Where-Object { $_ -match '^ADMIN_TOKEN=' }) {
    $lines = $lines | ForEach-Object { if ($_ -match '^ADMIN_TOKEN=') { "ADMIN_TOKEN=$token" } else { $_ } }
  } else {
    $lines += @("", "# Token de la pagina /admin", "ADMIN_TOKEN=$token")
  }
  [System.IO.File]::WriteAllLines($envFile, [string[]]$lines)
  Say "Genere un token de administracion: esta en .env (linea ADMIN_TOKEN)."
}

$front = Join-Path $Root "frontend"

# 3. Puertos: si los ocupa un Remus viejo, se detiene; si es otro programa, se avisa.
function Free-Port($port) {
  $conns = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
  foreach ($c in $conns) {
    $procId = $c.OwningProcess
    $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue).CommandLine
    if ($cmd -and ($cmd -match 'digital_twin\.interfaces\.http\.app' -or $cmd.Contains($front) -or $cmd.Contains((Join-Path $Root 'backend')))) {
      Say "Detengo un Remus anterior que ocupaba el puerto $port (pid $procId)."
      taskkill /PID $procId /T /F | Out-Null
    } else {
      Fail "El puerto $port lo usa otro programa (pid $procId). Cierralo y vuelve a intentar."
    }
  }
  for ($i = 0; $i -lt 30; $i++) {
    if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { return }
    Start-Sleep -Milliseconds 200
  }
  Fail "El puerto $port sigue ocupado."
}
Free-Port $ApiPort
Free-Port $WebPort

# 4. Dependencias (rapido si ya estan)
Say "Preparando backend (Python)..."
Push-Location (Join-Path $Root "backend")
& uv sync --extra dev --extra osm -q 2>$null
if ($LASTEXITCODE -ne 0) { & uv sync --extra dev -q; if ($LASTEXITCODE -ne 0) { Fail "uv sync fallo." } }
Pop-Location
$marker = Join-Path $front "node_modules\.modules.yaml"
if (-not (Test-Path $marker) -or ((Get-Item (Join-Path $front "pnpm-lock.yaml")).LastWriteTime -gt (Get-Item $marker).LastWriteTime)) {
  Say "Instalando dependencias web (solo la primera vez)..."
  Push-Location $front
  $rest = @(); if ($Pnpm.Length -gt 1) { $rest = $Pnpm[1..($Pnpm.Length - 1)] }
  & $Pnpm[0] @rest install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) { Fail "No pude instalar las dependencias web." }
  Pop-Location
}

# 5. Arranque
$api = $null; $web = $null
try {
  $api = Start-Process -FilePath "uv" -WorkingDirectory (Join-Path $Root "backend") -NoNewWindow -PassThru -ArgumentList @(
    "run", "uvicorn", "digital_twin.interfaces.http.app:create_app", "--factory",
    "--host", "127.0.0.1", "--port", "$ApiPort", "--reload", "--reload-dir", "src")

  Say "Esperando la API..."
  $ok = $false
  for ($i = 0; $i -lt 120; $i++) {
    if ($api.HasExited) { Fail "La API no arranco; revisa el error de arriba." }
    try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$ApiPort/health" | Out-Null; $ok = $true; break } catch { Start-Sleep -Milliseconds 500 }
  }
  if (-not $ok) { Fail "La API no respondio en 60 s." }

  $web = Start-Process -FilePath "node" -WorkingDirectory $front -NoNewWindow -PassThru -ArgumentList @(
    "node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "$WebPort", "--strictPort")

  $url = "http://localhost:$WebPort"
  for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $url | Out-Null; break } catch { Start-Sleep -Milliseconds 500 }
  }
  Write-Host ""
  Write-Host "OK Remus listo: $url   (admin: $url/admin)   Ctrl+C para detener" -ForegroundColor Green
  Write-Host ""
  if (-not $NoOpen) { Start-Process $url }

  while (-not $api.HasExited -and -not $web.HasExited) { Start-Sleep -Seconds 1 }
  Write-Host "Un proceso de Remus termino inesperadamente; revisa el error de arriba." -ForegroundColor Red
}
finally {
  Say "Deteniendo Remus..."
  foreach ($p in @($web, $api)) {
    if ($p -and -not $p.HasExited) { taskkill /PID $p.Id /T /F 2>$null | Out-Null }
  }
}
