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

    croma_api_key: str = ""
    croma_base_url: str = "https://api.croma.run"
    croma_timeout_seconds: float = 12.0
    croma_fallback_to_cache: bool = True

    cases_dir: str = str(REPO_ROOT / "cases")
    croma_cache_dir: str = str(REPO_ROOT / "cases" / "cache")
    projects_dir: str = str(REPO_ROOT / "projects")

    def resolved_cases_dir(self) -> Path:
        p = Path(self.cases_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_cache_dir(self) -> Path:
        p = Path(self.croma_cache_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()

    def resolved_projects_dir(self) -> Path:
        p = Path(self.projects_dir)
        return p if p.is_absolute() else (REPO_ROOT / "backend" / p).resolve()
