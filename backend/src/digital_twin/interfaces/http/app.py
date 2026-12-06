"""Aplicación FastAPI: expone los casos de uso por HTTP."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from digital_twin.domain.errors import (
    CaseNotFoundError,
    DomainValidationError,
    ExternalIntegrationError,
    InvariantViolationError,
)
from digital_twin.domain.models import (
    FinancialAssumptions,
    LaneOverride,
    OptimizationConstraints,
    ProposalPatch,
    SignalPhaseOverride,
)
from digital_twin.interfaces.http.rate_limit import ai_quota
from digital_twin.interfaces.http.dependencies import (
    get_organism_registry,
    get_area_store,
    get_case_repository,
    get_compare_use_case,
    get_croma_use_case,
    get_ai_draft_use_case,
    get_optimize_use_case,
    get_pipeline_info,
    get_settings,
    get_vpn_use_case,
)
from digital_twin.interfaces.http.routes_areas import router as areas_router
from digital_twin.interfaces.http.routes_options import router as options_router
from digital_twin.interfaces.http.routes_projects import router as projects_router
from digital_twin.interfaces.http.routes_variables import router as variables_router
from digital_twin.interfaces.http.schemas import (
    CompareRequestDTO,
    CromaEnrichRequestDTO,
    DelayVpnRequestDTO,
    OptimizeRequestDTO,
)


_LAYER_REGISTRY: dict[str, tuple[str, str, str]] = {
    "osm_costanera_ways": ("layers", "osm_costanera_ways.geojson", "geojson"),
    "osm_costanera_buildings": ("layers", "osm_costanera_buildings.geojson", "geojson"),
    "censo_2024_costanera": ("layers", "censo_2024_costanera.geojson", "geojson"),
    "croma_red_geometries": ("cache", "croma_red_geometries.json", "json"),
    "croma_stop_pc207": ("cache", "croma_stop_pc207.json", "json"),
    "rem20_hospital_metropolitano_2021": ("layers", "rem20_hospital_metropolitano_2021.json", "json"),
    "osm_el_cortijo_ways": ("layers", "osm_el_cortijo_ways.geojson", "geojson"),
}


_AREA_LAYERS = ("vias", "semaforos", "paraderos", "equipamientos")


def _layers_for_case(case_id: str) -> list[str]:
    if case_id.startswith("costanera_"):
        layers = [
            "osm_costanera_ways",
            "osm_costanera_buildings",
            "censo_2024_costanera",
            "croma_red_geometries",
            "croma_stop_pc207",
        ]
        if "holanda" in case_id:
            layers.append("rem20_hospital_metropolitano_2021")
        return layers
    if case_id == "el_cortijo_patagonica":
        return ["osm_el_cortijo_ways"]
    return []


def _resolve_layer_path(cases_dir: Path, layer_name: str) -> Path | None:
    spec = _LAYER_REGISTRY.get(layer_name)
    if spec is None:
        return None
    subdir, filename, _ = spec
    base_dir = cases_dir.resolve()
    target = (base_dir / subdir / filename).resolve()
    if not target.is_relative_to(base_dir) or not target.is_file():
        return None
    return target


MAX_PDF_BYTES = 25 * 1024 * 1024


def create_app() -> FastAPI:
    app = FastAPI(
        title="Remus API (motor Karp)",
        version="0.1.0",
        description="Gemelo digital reproducible de movilidad urbana, evidencia Croma, Mistral y riesgo B2B.",
    )
    get_organism_registry()  # configura la lista blanca de organismos antes de servir
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in get_settings().cors_origins.split(",") if o.strip()],
        allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(projects_router)
    app.include_router(variables_router)
    app.include_router(areas_router)
    app.include_router(options_router)
    from digital_twin.interfaces.http.routes_developer import router as developer_router

    app.include_router(developer_router)
    from digital_twin.interfaces.http.routes_admin import router as admin_router

    app.include_router(admin_router)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/cases")
    def list_cases() -> dict[str, list[str]]:
        return {"case_ids": get_case_repository().list_case_ids()}

    @app.get("/api/cases/{case_id}")
    def get_case(case_id: str) -> dict:
        try:
            case = get_case_repository().get_case(case_id)
            return asdict(case)
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/cases/{case_id}/layers")
    def list_case_layers(case_id: str) -> dict:
        try:
            get_case_repository().get_case(case_id)
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        if case_id.startswith("area:"):
            return {
                "case_id": case_id,
                "layers": [
                    {"name": n, "source_dir": "area_cache", "filename": f"{case_id[5:]}.json",
                     "format": "geojson", "available": True,
                     "url": f"/api/cases/{case_id}/layers/{n}"}
                    for n in _AREA_LAYERS
                ],
            }
        cases_dir = get_settings().resolved_cases_dir()
        items = []
        for name in _layers_for_case(case_id):
            spec = _LAYER_REGISTRY[name]
            path = _resolve_layer_path(cases_dir, name)
            items.append(
                {
                    "name": name,
                    "source_dir": spec[0],
                    "filename": spec[1],
                    "format": spec[2],
                    "available": path is not None,
                    "url": f"/api/cases/{case_id}/layers/{name}",
                }
            )
        return {"case_id": case_id, "layers": items}

    @app.get("/api/cases/{case_id}/layers/{layer_name}")
    def get_case_layer(case_id: str, layer_name: str) -> dict:
        try:
            get_case_repository().get_case(case_id)
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        if case_id.startswith("area:"):
            if layer_name not in _AREA_LAYERS:
                raise HTTPException(status_code=404, detail=f"Capa '{layer_name}' no disponible para '{case_id}'")
            return get_area_store().get_layers(case_id[5:])[layer_name]

        if layer_name not in _layers_for_case(case_id):
            raise HTTPException(status_code=404, detail=f"Capa '{layer_name}' no disponible para '{case_id}'")

        path = _resolve_layer_path(get_settings().resolved_cases_dir(), layer_name)
        if path is None:
            raise HTTPException(status_code=404, detail=f"Archivo de capa '{layer_name}' no encontrado")

        return json.loads(path.read_text(encoding="utf-8"))

    @app.post("/api/simulate/compare")
    def compare_scenarios(req: CompareRequestDTO) -> dict:
        patch = None
        if req.proposal is not None:
            patch = ProposalPatch(
                id=req.proposal.id,
                name=req.proposal.name,
                summary=req.proposal.summary,
                signal_overrides=tuple(
                    SignalPhaseOverride(
                        intersection_id=ov.intersection_id,
                        phase_id=ov.phase_id,
                        green_s=ov.green_s,
                    )
                    for ov in req.proposal.signal_overrides
                ),
                lane_overrides=tuple(
                    LaneOverride(
                        link_id=ov.link_id,
                        lanes=ov.lanes,
                        saturation_flow_vph=ov.saturation_flow_vph,
                    )
                    for ov in req.proposal.lane_overrides
                ),
                offset_overrides=req.proposal.offset_overrides,
                stagger_overrides=req.proposal.stagger_overrides,
                assumptions=tuple(req.proposal.assumptions),
                data_gaps=tuple(req.proposal.data_gaps),
                source_pages=tuple(req.proposal.source_pages),
                confirmed_by_human=req.proposal.confirmed_by_human,
            )
        try:
            if req.project_id:
                from digital_twin.interfaces.http.routes_calibration import (
                    build_project_compare_use_case,
                )

                compare_uc = build_project_compare_use_case(req.project_id, req.case_id)
            else:
                compare_uc = get_compare_use_case()
            results = compare_uc.execute(
                case_id=req.case_id,
                proposal=patch,
                demand_id=req.demand_id,
                dt_s=req.dt_s,
                record_timeline=req.record_timeline,
            )
            return {"comparisons": [asdict(r) for r in results]}
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except (DomainValidationError, ValueError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except InvariantViolationError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.post("/api/simulate/optimize")
    def optimize_signal_plan(req: OptimizeRequestDTO) -> dict:
        try:
            constraints = OptimizationConstraints(
                max_transversal_saturation=req.max_transversal_saturation,
                min_green_s=req.min_green_s,
                max_green_s=req.max_green_s,
                objective=req.objective,
                preserve_cycle=req.preserve_cycle,
                max_evaluations=req.max_evaluations,
            )
            if req.project_id:
                from digital_twin.interfaces.http.routes_calibration import (
                    build_project_optimize_use_case,
                )

                optimize_uc = build_project_optimize_use_case(req.project_id, req.case_id)
            else:
                optimize_uc = get_optimize_use_case()
            result = optimize_uc.execute(
                case_id=req.case_id,
                demand_id=req.demand_id,
                constraints=constraints,
                dt_s=req.dt_s,
            )
            return asdict(result)
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except (DomainValidationError, ValueError) as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except InvariantViolationError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.post("/api/finance/vpn")
    def evaluate_vpn(req: DelayVpnRequestDTO) -> dict:
        try:
            assumptions = FinancialAssumptions(
                currency=req.currency,
                capex_musd=req.capex_musd,
                annual_net_cashflow_musd=req.annual_net_cashflow_musd,
                operating_years=req.operating_years,
                discount_rate_annual=req.discount_rate_annual,
                delay_months=req.delay_months,
                monthly_holding_cost_musd=req.monthly_holding_cost_musd,
                redesign_cost_musd=req.redesign_cost_musd,
                salvage_value_musd=req.salvage_value_musd,
                is_cancelled=req.is_cancelled,
                notes=req.notes,
            )
            result = get_vpn_use_case().execute(assumptions)
            return asdict(result)
        except DomainValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    @app.post("/api/croma/enrich")
    async def enrich_with_croma(req: CromaEnrichRequestDTO) -> dict:
        try:
            records = await get_croma_use_case().execute(
                case_id=req.case_id,
                normative_query=req.normative_query,
            )
            return {"records": [asdict(r) for r in records]}
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ExternalIntegrationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    def _draft_use_case():  # resuelto en runtime para permitir monkeypatch
        return get_ai_draft_use_case()

    @app.post("/api/ai/draft-proposal", dependencies=[Depends(ai_quota)])
    @app.post("/api/mistral/draft-proposal", dependencies=[Depends(ai_quota)])
    async def draft_proposal(
        case_id: str = Form(...),
        user_prompt: str = Form(..., max_length=4000),
        pdf: UploadFile | None = File(default=None),
    ) -> dict:
        pdf_bytes = await pdf.read(MAX_PDF_BYTES + 1) if pdf is not None else None
        if pdf_bytes is not None and len(pdf_bytes) > MAX_PDF_BYTES:
            raise HTTPException(status_code=413, detail="El PDF supera el límite de 25 MB.")
        pdf_name = pdf.filename if pdf is not None else None
        try:
            draft = await _draft_use_case().execute(
                case_id=case_id,
                user_prompt=user_prompt,
                pdf_bytes=pdf_bytes,
                pdf_filename=pdf_name,
            )
            return {"draft": asdict(draft), "pipeline": get_pipeline_info(pdf_bytes is not None)}
        except CaseNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except DomainValidationError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except ExternalIntegrationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    from digital_twin.interfaces.http.routes_documents import router as documents_router

    app.include_router(documents_router, dependencies=[Depends(ai_quota)])

    from digital_twin.interfaces.http.routes_ai import router as ai_router

    app.include_router(ai_router, dependencies=[Depends(ai_quota)])

    from digital_twin.interfaces.http.routes_calibration import router as calibration_router

    app.include_router(calibration_router, dependencies=[Depends(ai_quota)])

    from digital_twin.interfaces.http.routes_intent import router as intent_router

    app.include_router(intent_router)

    from digital_twin.interfaces.http.routes_evidence import router as evidence_router

    app.include_router(evidence_router, dependencies=[Depends(ai_quota)])

    from digital_twin.interfaces.http.routes_geo import router as geo_router

    app.include_router(geo_router)
    return app
