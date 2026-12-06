"""Proyectos: dominio, casos de uso, repositorio JSON y HTTP."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.projects import (
    CreateProjectFromUseCase,
    DeleteProjectUseCase,
    ProjectNotFoundError,
    RenameProjectUseCase,
    SaveProposalUseCase,
    SaveRunUseCase,
)
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import ProposalPatch
from digital_twin.domain.project import RunSummary, SavedProposal
from digital_twin.infrastructure.persistence.json_project_repository import (
    DEFAULT_TEMPLATES,
    JsonProjectRepository,
)
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http.app import create_app

REPO_CASES = Path(__file__).resolve().parents[2] / "cases"


@pytest.fixture
def repo(tmp_path: Path) -> JsonProjectRepository:
    return JsonProjectRepository(REPO_CASES, tmp_path / "projects")


def _prop(label: str = "A") -> SavedProposal:
    return SavedProposal(
        label=label,
        created_at="2026-01-02T00:00:00+00:00",
        origin="manual",
        patch=ProposalPatch(id="p1", name="n", summary="s"),
    )


def test_templates_json_points_to_existing_cases() -> None:
    data = json.loads(DEFAULT_TEMPLATES.read_text(encoding="utf-8"))
    assert len(data["templates"]) >= 3
    for t in data["templates"]:
        assert (REPO_CASES / f"{t['base_case_id']}.json").is_file()


def test_demos_and_templates_listed(repo: JsonProjectRepository) -> None:
    projects = {p.id: p for p in repo.list_all()}
    case = json.loads((REPO_CASES / "costanera_nueva_tajamar.json").read_text(encoding="utf-8"))
    demo = projects["demo:costanera_nueva_tajamar"]
    assert demo.kind == "demo" and demo.name == case["name"]
    assert demo.base_case_id == "costanera_nueva_tajamar"
    assert projects["template:acceso-centro-comercial"].name == "Acceso a centro comercial"


def test_demo_and_template_immutable(repo: JsonProjectRepository) -> None:
    for pid in ("demo:costanera_nueva_tajamar", "template:corredor-paraderos"):
        with pytest.raises(DomainValidationError):
            RenameProjectUseCase(repo).execute(pid, name="x")
        with pytest.raises(DomainValidationError):
            SaveProposalUseCase(repo).execute(pid, _prop())
        with pytest.raises(DomainValidationError):
            SaveRunUseCase(repo).execute(pid, RunSummary("r", "t", "p1"))
        with pytest.raises(DomainValidationError):
            DeleteProjectUseCase(repo).execute(pid)


def test_user_lifecycle(repo: JsonProjectRepository, tmp_path: Path) -> None:
    p = CreateProjectFromUseCase(repo).execute("demo:costanera_nueva_tajamar", "Mi proyecto")
    assert p.kind == "user" and p.base_case_id == "costanera_nueva_tajamar"
    assert (tmp_path / "projects" / f"{p.id}.json").is_file()
    assert not list((tmp_path / "projects").glob("*.tmp"))

    p = SaveProposalUseCase(repo).execute(p.id, _prop())
    p = SaveRunUseCase(repo).execute(p.id, RunSummary("r1", "t", "p1", {"delay_s": 3.5}))
    p = RenameProjectUseCase(repo).execute(p.id, name="Otro", notes="nota")
    again = repo.get(p.id)
    assert again == p
    assert again.name == "Otro" and again.notes == "nota"
    assert again.saved_proposals[0].patch.id == "p1"
    assert again.runs[0].metrics == {"delay_s": 3.5}
    assert any(x.id == p.id for x in repo.list_all())

    DeleteProjectUseCase(repo).execute(p.id)
    with pytest.raises(ProjectNotFoundError):
        repo.get(p.id)


def test_create_rejects_user_source_and_bad_ids(repo: JsonProjectRepository) -> None:
    p = CreateProjectFromUseCase(repo).execute("template:corredor-paraderos", "U")
    with pytest.raises(DomainValidationError):
        CreateProjectFromUseCase(repo).execute(p.id, "dup")
    with pytest.raises(ProjectNotFoundError):
        repo.get("../../etc/passwd")
    with pytest.raises(ProjectNotFoundError):
        CreateProjectFromUseCase(repo).execute("demo:nope", "x")
    with pytest.raises(DomainValidationError):
        CreateProjectFromUseCase(repo).execute("demo:costanera_nueva_tajamar", "  ")


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(
        deps, "get_project_repository", lambda: JsonProjectRepository(REPO_CASES, tmp_path / "pr")
    )
    from digital_twin.interfaces.http import routes_projects

    monkeypatch.setattr(routes_projects, "get_project_repository", deps.get_project_repository)
    return TestClient(create_app())


def test_http_flow(client: TestClient) -> None:
    lst = client.get("/api/projects").json()["projects"]
    kinds = {p["kind"] for p in lst}
    assert kinds == {"template", "demo"}
    assert client.get("/api/projects/demo:nope").status_code == 404

    r = client.patch("/api/projects/demo:costanera_nueva_tajamar", json={"name": "x"})
    assert r.status_code == 403
    assert client.delete("/api/projects/template:corredor-paraderos").status_code == 403

    r = client.post(
        "/api/projects", json={"from_id": "demo:costanera_nueva_tajamar", "name": "Mío"}
    )
    assert r.status_code == 201
    pid = r.json()["id"]
    assert r.json()["editable"] is True

    r = client.post(
        f"/api/projects/{pid}/proposals",
        json={
            "label": "Más verde",
            "origin": "ia",
            "patch": {
                "id": "x",
                "name": "n",
                "signal_overrides": [{"intersection_id": "i", "phase_id": "f", "green_s": 30}],
            },
        },
    )
    assert r.status_code == 201
    assert r.json()["saved_proposals"][0]["origin"] == "ia"
    assert client.post(
        f"/api/projects/{pid}/proposals",
        json={"label": "x", "origin": "otro", "patch": {"id": "x", "name": "n"}},
    ).status_code == 422

    r = client.post(f"/api/projects/{pid}/runs", json={"proposal_ref": "x", "metrics": {"a": 1}})
    assert r.status_code == 201 and len(r.json()["runs"]) == 1

    r = client.patch(f"/api/projects/{pid}", json={"name": "Nuevo", "notes": "n"})
    assert r.json()["name"] == "Nuevo"
    assert client.get(f"/api/projects/{pid}").json()["notes"] == "n"
    assert client.delete(f"/api/projects/{pid}").status_code == 204
    assert client.get(f"/api/projects/{pid}").status_code == 404


# --- tipo de proyecto (paso 1 de docs/decisiones/variables-por-tipo.md) ---------------------------

def _user_project(repo: JsonProjectRepository, **kw: str) -> str:
    return CreateProjectFromUseCase(repo).execute("demo:costanera_nueva_tajamar", "Mi proyecto", **kw).id


def test_tipo_catalogo_deriva_familia_y_persiste(repo: JsonProjectRepository) -> None:
    pid = _user_project(repo, tipo="mall")
    p = repo.get(pid)
    assert (p.tipo, p.base_tipo) == ("mall", "acceso")
    assert repo.get(pid).base_tipo == "acceso"  # sobrevive a releer del disco


def test_tipo_libre_exige_familia(repo: JsonProjectRepository) -> None:
    with pytest.raises(DomainValidationError):
        _user_project(repo, tipo="Aeropuerto")
    p = repo.get(_user_project(repo, tipo="Aeropuerto", base_tipo="barrio"))
    assert (p.tipo, p.base_tipo) == ("Aeropuerto", "barrio")


def test_tipo_rechaza_familia_invalida(repo: JsonProjectRepository) -> None:
    with pytest.raises(DomainValidationError):
        _user_project(repo, tipo="mall", base_tipo="rotonda")


def test_proyecto_sin_tipo_queda_vacio_y_se_puede_fijar(repo: JsonProjectRepository) -> None:
    pid = _user_project(repo)
    assert (repo.get(pid).tipo, repo.get(pid).base_tipo) == ("", "")
    p = RenameProjectUseCase(repo).execute(pid, tipo="cruce_semaforizado")
    assert (p.tipo, p.base_tipo) == ("cruce_semaforizado", "cruce")


def test_tipo_no_editable_en_demo(repo: JsonProjectRepository) -> None:
    with pytest.raises(DomainValidationError):
        RenameProjectUseCase(repo).execute("demo:costanera_nueva_tajamar", tipo="mall")


def test_http_tipo_en_alta_resumen_y_patch(client: TestClient) -> None:
    r = client.post("/api/projects", json={"from_id": "demo:costanera_nueva_tajamar", "name": "X", "tipo": "hospital"})
    assert r.status_code == 201 and (r.json()["tipo"], r.json()["base_tipo"]) == ("hospital", "acceso")
    pid = r.json()["id"]
    listed = {p["id"]: p for p in client.get("/api/projects").json()["projects"]}
    assert listed[pid]["base_tipo"] == "acceso"
    r2 = client.patch(f"/api/projects/{pid}", json={"tipo": "ciclovia"})
    assert r2.status_code == 200 and r2.json()["base_tipo"] == "corredor"
    assert client.patch(f"/api/projects/{pid}", json={"tipo": "x", "base_tipo": "zzz"}).status_code == 422
    assert client.post("/api/projects", json={"from_id": "demo:costanera_nueva_tajamar", "name": "Y", "tipo": "Raro"}).status_code == 422
