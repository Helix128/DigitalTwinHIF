"""API de administración (/api/admin/*): protegida por ADMIN_TOKEN (header X-Admin-Token)."""

from __future__ import annotations

import hmac
import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from digital_twin.domain.errors import DomainError
from digital_twin.infrastructure.admin.inspector import PURGE_KINDS, AdminInspector, dir_stats
from digital_twin.interfaces.http import dependencies as deps


def require_admin(request: Request) -> None:
    token = deps.get_settings().admin_token
    if not token:
        raise HTTPException(status_code=503, detail="Administración deshabilitada: define ADMIN_TOKEN en .env")
    given = request.headers.get("X-Admin-Token", "")
    if not hmac.compare_digest(given.encode(), token.encode()):
        raise HTTPException(status_code=401, detail="Token de administración inválido")


router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])


def _inspector() -> AdminInspector:
    return AdminInspector(deps.get_settings())


@router.get("/check")
def check() -> dict[str, bool]:
    return {"ok": True}


def _user_projects() -> list[Any]:
    return [p for p in deps.get_project_repository().list_all() if p.kind == "user"]


@router.get("/overview")
def overview() -> dict[str, Any]:
    ins = _inspector()
    repo = deps.get_project_repository()
    all_p = repo.list_all()
    users = [p for p in all_p if p.kind == "user"]
    osm = ins.osm()
    carpetas = ins.carpetas()
    return {
        "kpis": {
            "proyectos": len(users),
            "demos": sum(1 for p in all_p if p.kind == "demo"),
            "corridas": sum(len(p.runs) for p in users),
            "propuestas": sum(len(p.saved_proposals) for p in users),
            "zonas": len(ins.zonas()),
            "paquetes_evidencia": len(ins.evidencia()),
            "llamadas_croma_24h": ins.croma_calls_24h(),
            "documentos": ins.documentos()["archivos"],
        },
        "osm": {"disponible": osm["disponible"], "fecha_datos": (osm["meta"] or {}).get("data_timestamp")},
        "storage_total_bytes": sum(c["bytes"] for c in carpetas),
    }


@router.get("/osm")
def osm_status() -> dict[str, Any]:
    return _inspector().osm()


@router.post("/osm/rebuild", status_code=202)
def osm_rebuild() -> JSONResponse:
    try:
        _inspector().start_rebuild()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail="Ya hay una reconstrucción en curso.") from exc
    return JSONResponse({"estado": "en_curso"}, status_code=202)


@router.get("/data")
def data() -> dict[str, Any]:
    ins = _inspector()
    return {"zonas": ins.zonas(), "croma": ins.croma(), "evidencia": ins.evidencia(), "documentos": ins.documentos()}


@router.delete("/data/{tipo}")
def purge(tipo: str) -> dict[str, int]:
    if tipo not in PURGE_KINDS:
        raise HTTPException(status_code=404, detail=f"Tipo desconocido; usa uno de {list(PURGE_KINDS)}")
    return _inspector().purge(tipo)


@router.get("/quotas")
def quotas() -> dict[str, Any]:
    return _inspector().quotas()


@router.get("/technical")
def technical() -> dict[str, Any]:
    ins = _inspector()
    templates = Path(__file__).resolve().parents[4] / "data" / "templates.json"
    try:
        raw = json.loads(templates.read_text(encoding="utf-8")).get("templates", [])
    except (OSError, ValueError):
        raw = []
    plantillas = [
        {"id": t["id"], "name": t["name"], "description": t.get("description", ""), "base_case_id": t["base_case_id"]}
        for t in raw if isinstance(t, dict) and {"id", "name", "base_case_id"} <= set(t)
    ]
    repo = deps.get_case_repository()
    casos = []
    for cid in repo.list_case_ids():
        if cid.startswith("area:"):
            continue
        try:
            case = repo.get_case(cid)
        except DomainError:
            continue
        casos.append({"id": cid, "nombre": case.name, "supuestos": ins.supuestos(case)})
    return {"plantillas": plantillas, "casos": casos, "config": ins.config()}


@router.get("/memory")
def memory() -> dict[str, Any]:
    projects_dir = deps.get_settings().resolved_projects_dir()
    out = []
    for p in _user_projects():
        nbytes, _ = dir_stats(projects_dir / f"{p.id}.json")
        out.append({
            "id": p.id, "nombre": p.name, "tipo": p.mode, "creado": p.created_at or None,
            "actualizado": p.updated_at or None, "corridas": len(p.runs), "propuestas": len(p.saved_proposals),
            "supuestos_ajustados": len(p.assumption_overrides), "bytes": nbytes,
        })
    return {"proyectos": out}


@router.get("/storage")
def storage() -> dict[str, Any]:
    ins = _inspector()
    return {"carpetas": ins.carpetas(), "disco": ins.disco()}
