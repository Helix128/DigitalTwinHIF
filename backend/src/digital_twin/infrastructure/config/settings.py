"""Configuración tipada desde variables de entorno y `.env`."""

from __future__ import annotations

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


REPO_ROOT = Path(__file__).resolve().parents[5]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    log_level: str = "INFO"

    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"
    mistral_ocr_model: str = "mistral-ocr-latest"

    llm_provider: str = "inkling"
    inkling_api_key: str = ""
    inkling_base_url: str = "https://inkling.velum.sh/v1"
    inkling_model: str = "inkling-2-mini"
    # Lectura de PDFs en "crear proyecto desde licitación": cuántos se leen y cuántas llamadas en paralelo.
    inkling_enrich_top_k: int = 8
    inkling_max_concurrency: int = 6

    croma_api_key: str = ""
    croma_base_url: str = "https://api.croma.run"
    croma_timeout_seconds: float = 12.0
    croma_fallback_to_cache: bool = True
    # "paid": el límite real son los créditos; "free": topes por hora/24 h del plan gratis.
    croma_plan: str = "paid"
    # Tope de seguridad local por endpoint en 24 h con plan pagado (0 = sin tope).
    croma_daily_budget_per_endpoint: int = 300

    firecrawl_api_key: str = ""
    firecrawl_base_url: str = "https://api.firecrawl.dev"
    firecrawl_timeout_seconds: float = 20.0

    # Ticket de la API de Mercado Público (opcional). Vacío = adaptador deshabilitado (usa JSON).
    mercado_publico_ticket: str = ""
    mercado_publico_base_url: str = "https://api.mercadopublico.cl/servicios/v1/publico"
    mercado_publico_daily_limit: int = 100  # tope local conservador por día
    mercado_publico_cache_dir: str = str(REPO_ROOT / "backend" / "data" / "mercado_publico_cache")
    references_dir: str = str(REPO_ROOT / "cases" / "references")

    cases_dir: str = str(REPO_ROOT / "cases")
    croma_cache_dir: str = str(REPO_ROOT / "cases" / "cache")
    projects_dir: str = str(REPO_ROOT / "projects")
    areas_dir: str = str(REPO_ROOT / "backend" / "data" / "area_cache")
    # Consultas por minuto e IP a endpoints que gastan IA/APIs externas (0 = sin límite).
    ai_rate_limit_per_min: int = 40
    # Orígenes CORS extra separados por coma; siempre se permite localhost/127.0.0.1 en cualquier puerto.
    cors_origins: str = ""
    # Índice OSM local (Geofabrik Chile); vacío o inexistente = solo Overpass.
    osm_index_path: str = str(REPO_ROOT / "backend" / "data" / "osm" / "chile.sqlite")
    osm_extract_path: str = str(REPO_ROOT / "backend" / "data" / "osm" / "chile-latest.osm.pbf")
    doc_cache_dir: str = str(REPO_ROOT / "backend" / "data" / "doc_cache")
    # Token de la API /api/admin/*; vacío = administración deshabilitada (503).
    admin_token: str = ""
    croma_agent_cache_dir: str = str(REPO_ROOT / "backend" / "data" / "croma_cache")
    evidence_packs_dir: str = str(REPO_ROOT / "backend" / "data" / "evidence_packs")
    organismos_path: str = str(REPO_ROOT / "backend" / "data" / "organismos.json")
    area_cache_ttl_days: int = 30
    # Lista separada por comas; se prueban en orden (espejos públicos de Overpass).
    overpass_url: str = (
        "https://overpass-api.de/api/interpreter,"
        "https://overpass.private.coffee/api/interpreter,"
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter"
    )

    def resolved_cases_dir(self) -> Path:
        p = Path(self.cases_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_references_dir(self) -> Path:
        p = Path(self.references_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_cache_dir(self) -> Path:
        p = Path(self.croma_cache_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_projects_dir(self) -> Path:
        p = Path(self.projects_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_areas_dir(self) -> Path:
        p = Path(self.areas_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()
