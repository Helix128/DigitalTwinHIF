#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root/backend"

# Los checks usan casos locales y no requieren credenciales externas.
export CROMA_API_KEY="" MISTRAL_API_KEY="" CROMA_FALLBACK_TO_CACHE=true
export CASES_DIR="$repo_root/cases" CROMA_CACHE_DIR="$repo_root/cases/cache"

uv sync --locked --extra dev
status=0
uv run pytest -v || status=1

uv run python -Eu - <<'PY' || status=1
import math
import socket
import subprocess
import sys
import time

import httpx


def verify_api(client, server):
    for _ in range(100):
        if server.poll() is not None:
            raise RuntimeError(f"Uvicorn terminó antes de responder (código {server.returncode})")
        try:
            health = client.get("/health")
            break
        except (httpx.ConnectError, httpx.ConnectTimeout):
            time.sleep(0.1)
    else:
        raise RuntimeError("Uvicorn no respondió a /health")

    health.raise_for_status()
    assert health.json() == {"status": "ok"}
    print("GET /health OK")

    cases = client.get("/api/cases").raise_for_status().json()["case_ids"]
    tajamar = "costanera_nueva_tajamar"
    cortijo = "el_cortijo_patagonica"
    expected_cases = (tajamar, "costanera_holanda_hospital", cortijo)
    assert set(expected_cases).issubset(cases), cases
    print("GET /api/cases OK")

    case_path = f"/api/cases/{cortijo}"
    case = client.get(case_path).raise_for_status().json()
    assert case["id"] == cortijo and case["scenario_role"] == "optional"
    print(f"GET {case_path} OK")

    layers_path = f"/api/cases/{tajamar}/layers"
    layers = client.get(layers_path).raise_for_status().json()
    assert layers["case_id"] == tajamar
    entries = {layer["name"]: layer["format"] for layer in layers["layers"] if layer["available"]}
    assert entries["censo_2024_costanera"] == "geojson"
    assert entries["osm_costanera_buildings"] == "geojson"
    assert entries["croma_red_geometries"] == entries["croma_stop_pc207"] == "json"
    print(f"GET {layers_path} OK")

    census_path = f"{layers_path}/censo_2024_costanera"
    census = client.get(census_path).raise_for_status().json()
    assert census["type"] == "FeatureCollection"
    assert len(census["features"]) == 115
    print(f"GET {census_path} OK")

    for case_id in expected_cases:
        comparisons = client.post(
            "/api/simulate/compare", json={"case_id": case_id, "record_timeline": False}
        ).raise_for_status().json()["comparisons"]
        assert len(comparisons) == 3, case_id
        for comparison in comparisons:
            assert comparison["case_id"] == case_id
            base, proposal = comparison["base"], comparison["proposal"]
            assert base["demand_fingerprint"] == proposal["demand_fingerprint"], case_id
            assert base["requested_trips"] == proposal["requested_trips"], case_id
            for result in (base, proposal):
                pending = result["pending_in_network"] + result["pending_external"]
                assert result["completed_trips"] + pending == result["requested_trips"], case_id
                hours = result["total_person_delay_hours"]
                assert math.isfinite(hours) and hours > 0, case_id
                assert result["occupancy_assumption_note"], case_id
            assert comparison["delta_person_delay_hours"] == round(
                proposal["total_person_delay_hours"] - base["total_person_delay_hours"], 2
            ), case_id
        print(f"POST /api/simulate/compare OK ({case_id}, horas-persona)")

    evidence = client.post(
        "/api/croma/enrich", json={"case_id": tajamar}
    ).raise_for_status().json()["records"]
    ids = {record["id"] for record in evidence}
    assert {
        f"croma_red_stops_{tajamar}",
        "croma_leychile_1095541",
        "croma_contraloria_022426N12",
        "croma_contraloria_021269N09",
        "croma_cmf_regulations_inmobiliaria",
    }.issubset(ids), ids
    assert len(ids) == len(evidence)
    assert all(
        record["cached"] is True and record["status"] == "publicado" and record["via"] == "croma"
        for record in evidence
    )
    print("POST /api/croma/enrich OK (caché fusionada, Contraloría y CMF)")

    vpn = client.post(
        "/api/finance/vpn",
        json={
            "currency": "MUSD",
            "capex_musd": 200.0,
            "annual_net_cashflow_musd": 32.0,
            "operating_years": 15,
            "discount_rate_annual": 0.09,
            "delay_months": 18,
            "monthly_holding_cost_musd": 0.45,
            "redesign_cost_musd": 35.0,
        },
    ).raise_for_status().json()
    assert vpn["currency"] == "MUSD"
    assert vpn["delayed_npv_low_musd"] <= vpn["delayed_npv_mid_musd"] <= vpn["delayed_npv_high_musd"]
    assert vpn["delta_npv_mid_musd"] < 0
    print("POST /api/finance/vpn OK")


# En Windows `pass_fds` / `--fd` no están soportados; usar puerto libre directo en win32.
if sys.platform == "win32":
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = subprocess.Popen(
        [
            sys.executable, "-m", "uvicorn",
            "digital_twin.interfaces.http.app:create_app", "--factory", "--workers", "1",
            "--host", "127.0.0.1", "--port", str(port),
        ],
    )
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
            verify_api(client, server)
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()
else:
    # Reservar el puerto hasta que el servidor herede el socket elimina carreras.
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        fd = listener.fileno()
        server = subprocess.Popen(
            [
                sys.executable, "-m", "uvicorn",
                "digital_twin.interfaces.http.app:create_app", "--factory", "--workers", "1",
                "--fd", str(fd),
            ],
            pass_fds=(fd,),
        )

    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
            verify_api(client, server)
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait()
PY

smoke_msg=""
if [[ -f "$repo_root/frontend/package.json" ]]; then
    cd "$repo_root/frontend"
    if [[ -f pnpm-lock.yaml ]]; then
        pnpm install --frozen-lockfile || status=1
    else
        pnpm install --lockfile=false || status=1
    fi
    pnpm build || status=1
    pnpm exec tsc --noEmit || status=1
    pnpm test || status=1

    cd "$repo_root"
    if node scripts/smoke_browser.mjs --check 2>/dev/null; then
        if node scripts/smoke_browser.mjs; then
            smoke_msg="smoke navegador OK"
        else
            smoke_msg="smoke navegador FALLÓ"; status=1
        fi
    else
        smoke_msg="smoke omitido: falta chromium/playwright"
        printf '%s\n' "$smoke_msg"
    fi
else
    printf '%s\n' 'Frontend omitido: no existe frontend/package.json.'
    smoke_msg="frontend y smoke omitidos"
fi

if [[ $status -eq 0 ]]; then
    printf 'Resumen: pytest, API, build, tsc y vitest OK; %s.\n' "${smoke_msg:-smoke no ejecutado}"
else
    printf 'Resumen: HAY FALLOS (revisa arriba); %s.\n' "${smoke_msg:-smoke no ejecutado}"
fi
exit "$status"
