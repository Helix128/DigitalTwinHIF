"""Inspección y purga de las carpetas de datos del backend (solo para la API de administración).

Reglas de seguridad: cada ruta que se borra se valida con `resolve().is_relative_to(<carpeta propia>)`.
Nunca se tocan `_counters` (cupos Croma), proyectos ni `cases/**` (`croma_cache_dir` es de solo lectura).
"""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from digital_twin.application.data_agent import (
    CROMA_ENDPOINTS,
    CROMA_TTL_S,
    MAX_CROMA_PER_ENDPOINT,
    croma_limits,
)
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex
from digital_twin.infrastructure.config.settings import REPO_ROOT, Settings
from digital_twin.infrastructure.persistence.json_area_store import JsonAreaStore
from digital_twin.infrastructure.persistence.json_evidence_pack_store import JsonEvidencePackStore

PURGE_KINDS = ("zonas_vencidas", "zonas", "croma", "evidencia")
COUNTERS_DIR = "_counters"
BACKEND_DIR = REPO_ROOT / "backend"


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _rel(p: Path) -> str:
    try:
        return str(p.resolve().relative_to(REPO_ROOT))
    except ValueError:
        return str(p)


def dir_stats(path: Path) -> tuple[int, int]:
    """(bytes, archivos) de un archivo o carpeta, sin seguir enlaces simbólicos."""
    if path.is_file():
        return path.stat().st_size, 1
    total = count = 0
    if path.is_dir():
        for f in path.rglob("*"):
            try:
                if f.is_file() and not f.is_symlink():
                    total += f.stat().st_size
                    count += 1
            except OSError:
                continue
    return total, count


def _size(p: Path) -> int:
    try:
        return p.stat().st_size
    except OSError:
        return 0


# --- reconstrucción del índice OSM (subproceso) -------------------------------------------------

class OsmRebuildManager:
    """Una sola reconstrucción a la vez; corre en un subproceso para no congelar la API."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc: subprocess.Popen[bytes] | None = None
        self._start: str | None = None
        self._end: str | None = None
        self._log: Path | None = None

    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self, pbf: Path, out: Path, log: Path) -> None:
        with self._lock:
            if self.running():
                raise RuntimeError("running")
            log.parent.mkdir(parents=True, exist_ok=True)
            fh = open(log, "wb")
            try:
                self._proc = subprocess.Popen(
                    [sys.executable, "-m", "digital_twin.infrastructure.areas.osm_index_builder", str(pbf), str(out)],
                    cwd=BACKEND_DIR, stdout=fh, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                )
            finally:
                fh.close()
            self._log, self._start, self._end = log, _iso_now(), None

    def _last_line(self) -> str | None:
        if self._log is None:
            return None
        try:
            lines = [ln.strip() for ln in self._log.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
        except OSError:
            return None
        return lines[-1][:500] if lines else None

    def state(self) -> dict[str, Any]:
        with self._lock:
            if self._proc is None:
                return {"estado": "inactivo", "inicio": None, "fin": None, "mensaje": None}
            rc = self._proc.poll()
            if rc is None:
                return {"estado": "en_curso", "inicio": self._start, "fin": None, "mensaje": None}
            if self._end is None:
                self._end = _iso_now()
            msg = self._last_line()
            if rc == 0:
                return {"estado": "ok", "inicio": self._start, "fin": self._end, "mensaje": msg}
            return {"estado": "error", "inicio": self._start, "fin": self._end,
                    "mensaje": msg or f"El proceso terminó con código {rc}."}


REBUILD = OsmRebuildManager()


# --- inspector ----------------------------------------------------------------------------------

@dataclass
class AdminInspector:
    settings: Settings
    rebuild: OsmRebuildManager | None = None

    def __post_init__(self) -> None:
        if self.rebuild is None:
            self.rebuild = REBUILD

    # carpetas propias
    @property
    def areas_dir(self) -> Path:
        return self.settings.resolved_areas_dir()

    @property
    def croma_dir(self) -> Path:
        return Path(self.settings.croma_agent_cache_dir)

    @property
    def evidence_dir(self) -> Path:
        return Path(self.settings.evidence_packs_dir)

    @property
    def projects_dir(self) -> Path:
        return self.settings.resolved_projects_dir()

    @property
    def docs_dir(self) -> Path:
        return Path(self.settings.doc_cache_dir)

    @property
    def osm_index(self) -> Path | None:
        return Path(self.settings.osm_index_path) if self.settings.osm_index_path else None

    @property
    def osm_extract(self) -> Path:
        return Path(self.settings.osm_extract_path)

    # --- zonas ---
    def zonas(self) -> list[dict[str, Any]]:
        now = datetime.now(timezone.utc)
        out = []
        for m in JsonAreaStore(self.areas_dir).list_meta():
            out.append({
                "id": m.id, "nombre": m.name, "fecha": m.fetched_at or None, "vencida": m.is_stale(now),
                "bytes": _size(self.areas_dir / f"{m.id}.json") + _size(self.areas_dir / f"{m.id}.meta.json"),
            })
        return out

    # --- Croma (solo la caché del agente) ---
    def croma(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        if not self.croma_dir.is_dir():
            return out
        for d in sorted(self.croma_dir.iterdir()):
            if not d.is_dir() or d.name == COUNTERS_DIR:
                continue
            files = sorted(d.glob("*.json"))
            endpoint = d.name
            for f in files[:1]:
                try:
                    endpoint = str(json.loads(f.read_text(encoding="utf-8")).get("endpoint") or d.name)
                except (OSError, ValueError, AttributeError):
                    pass
            out.append({"endpoint": endpoint, "entradas": len(files), "bytes": sum(_size(f) for f in files)})
        return out

    # --- evidencia ---
    def evidencia(self) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        if not self.evidence_dir.is_dir():
            return out
        store = JsonEvidencePackStore(self.evidence_dir)
        for f in sorted(self.evidence_dir.glob("pack-*.json")):
            pack = store.get(f.stem)
            if pack is None:
                continue
            out.append({"id": pack.id, "proyecto": pack.project_id, "fecha": pack.created_at or None,
                        "items": len(pack.items), "bytes": _size(f)})
        return out

    def documentos(self) -> dict[str, int]:
        nbytes, _ = dir_stats(self.docs_dir)
        n = len(list(self.docs_dir.glob("*.bin"))) if self.docs_dir.is_dir() else 0
        return {"archivos": n, "bytes": nbytes}

    # --- purgas ---
    @staticmethod
    def _safe_unlink(p: Path, own: Path) -> int:
        """Borra `p` solo si resuelve dentro de `own`; devuelve bytes liberados (0 si se omite)."""
        try:
            if not p.resolve().is_relative_to(own.resolve()) or not p.exists() and not p.is_symlink():
                return -1
            n = _size(p)
            p.unlink()
            return n
        except OSError:
            return -1

    def purge(self, kind: str) -> dict[str, int]:
        deleted = freed = 0
        if kind in ("zonas", "zonas_vencidas"):
            now = datetime.now(timezone.utc)
            for m in JsonAreaStore(self.areas_dir).list_meta():
                if kind == "zonas_vencidas" and not m.is_stale(now):
                    continue
                got = [self._safe_unlink(self.areas_dir / f"{m.id}{s}", self.areas_dir) for s in (".json", ".meta.json")]
                if any(g >= 0 for g in got):
                    deleted += 1
                    freed += sum(g for g in got if g > 0)
        elif kind == "croma":
            if self.croma_dir.is_dir():
                for d in list(self.croma_dir.iterdir()):
                    if not d.is_dir() or d.is_symlink() or d.name == COUNTERS_DIR:
                        continue
                    for f in d.glob("*"):
                        g = self._safe_unlink(f, self.croma_dir)
                        if g >= 0:
                            deleted += 1
                            freed += g
                    try:
                        d.rmdir()
                    except OSError:
                        pass
        elif kind == "evidencia":
            if self.evidence_dir.is_dir():
                for f in self.evidence_dir.glob("pack-*.json"):
                    g = self._safe_unlink(f, self.evidence_dir)
                    if g >= 0:
                        deleted += 1
                        freed += g
        else:
            raise ValueError(kind)
        return {"borrados": deleted, "bytes": freed}

    # --- cuotas ---
    def quotas(self) -> dict[str, Any]:
        cache = FileCromaCache(self.croma_dir)
        usage = cache.usage_all()
        plan, presupuesto = self.settings.croma_plan, self.settings.croma_daily_budget_per_endpoint
        rows = []
        for ep in sorted(set(usage) | set(CROMA_ENDPOINTS)):
            hora, dia = usage.get(ep, (0, 0))
            tope_hora, tope_dia = croma_limits(ep, plan, presupuesto)
            rows.append({"endpoint": ep, "hora": hora, "dia": dia, "tope_hora": tope_hora, "tope_dia": tope_dia})
        return {
            "ia": {"por_minuto": self.settings.ai_rate_limit_per_min},
            "croma_plan": "gratis" if plan == "free" else "pagado",
            "creditos": cache.credits(),
            "croma": rows,
        }

    def croma_calls_24h(self) -> int:
        return sum(d for _, d in FileCromaCache(self.croma_dir).usage_all().values())

    # --- OSM ---
    def osm(self) -> dict[str, Any]:
        idx_path = self.osm_index
        disponible, meta = False, None
        if idx_path is not None and idx_path.is_file():
            idx = LocalOsmIndex(idx_path)
            try:
                disponible = idx.available()
                if disponible:
                    meta = self._meta(idx.meta())
            except Exception:  # noqa: BLE001 - archivo corrupto o a medias
                disponible, meta = False, None
        ext = self.osm_extract
        return {
            "disponible": disponible,
            "ruta": _rel(idx_path) if idx_path else "",
            "tamano_bytes": _size(idx_path) if idx_path else 0,
            "meta": meta,
            "extracto": {"existe": ext.is_file(), "ruta": _rel(ext), "tamano_bytes": _size(ext)},
            "osmium_instalado": importlib.util.find_spec("osmium") is not None,
            "reconstruccion": self.rebuild.state(),
        }

    @staticmethod
    def _meta(m: dict[str, str]) -> dict[str, Any]:
        out: dict[str, Any] = {k: m[k] for k in ("source", "data_timestamp", "built_at") if m.get(k)}
        try:
            out["counts"] = {str(k): int(v) for k, v in json.loads(m.get("counts", "{}")).items()}
        except (ValueError, TypeError, AttributeError):
            pass
        try:
            out["bounds"] = {k: float(m[k]) for k in ("minlat", "maxlat", "minlon", "maxlon")}
        except (KeyError, ValueError):
            pass
        return out

    def start_rebuild(self) -> None:
        """Lanza la reconstrucción. ValueError (400) si falta algo; RuntimeError (409) si ya corre."""
        idx_path = self.osm_index
        if idx_path is None:
            raise ValueError("No hay ruta de índice configurada (OSM_INDEX_PATH vacío).")
        if not self.osm_extract.is_file():
            raise ValueError(f"Falta el extracto OSM ({_rel(self.osm_extract)}); descárgalo de Geofabrik primero.")
        if importlib.util.find_spec("osmium") is None:
            raise ValueError("Falta la librería osmium: ejecuta `uv sync --extra osm` en backend/.")
        self.rebuild.start(self.osm_extract, idx_path, idx_path.parent / "rebuild.log")

    # --- almacenamiento ---
    def carpetas(self) -> list[dict[str, Any]]:
        osm_dir = self.osm_index.parent if self.osm_index else self.osm_extract.parent
        items = [
            ("Zonas preparadas", self.areas_dir), ("Respuestas Croma (agente)", self.croma_dir),
            ("Paquetes de evidencia", self.evidence_dir), ("Documentos descargados", self.docs_dir),
            ("Proyectos del usuario", self.projects_dir), ("Índice y extracto OSM", osm_dir),
            ("Registro de organismos", Path(self.settings.organismos_path)),
        ]
        out = []
        for name, p in items:
            nbytes, n = dir_stats(p)
            out.append({"nombre": name, "ruta": _rel(p), "bytes": nbytes, "archivos": n})
        return out

    def disco(self) -> dict[str, int]:
        p = self.areas_dir.parent
        while not p.exists() and p != p.parent:
            p = p.parent
        du = shutil.disk_usage(p)
        return {"total": du.total, "libre": du.free}

    # --- valores técnicos ---
    def config(self) -> dict[str, str | int | bool]:
        s = self.settings
        return {
            "llm_provider": s.llm_provider, "inkling_model": s.inkling_model, "mistral_model": s.mistral_model,
            "mistral_ocr_model": s.mistral_ocr_model, "area_cache_ttl_days": s.area_cache_ttl_days,
            "croma_ttl_dias": int(CROMA_TTL_S // 86400),
            "croma_por_endpoint_por_corrida": MAX_CROMA_PER_ENDPOINT if MAX_CROMA_PER_ENDPOINT else "sin límite",
            "croma_plan": s.croma_plan, "croma_tope_seguridad_24h": s.croma_daily_budget_per_endpoint,
            "ai_rate_limit_per_min": s.ai_rate_limit_per_min,
        }

    @staticmethod
    def supuestos(case: Any) -> list[dict[str, Any]]:
        """Supuestos clave de un caso (finanzas, demanda, ciclo de planes) con estado y fuente."""
        out: list[dict[str, Any]] = []
        fin = case.financial_defaults
        fin_src = (fin.notes or "")[:160] or "financial_defaults del caso"
        for clave, unidad in (
            ("capex_musd", "MUSD"), ("annual_net_cashflow_musd", "MUSD/año"), ("operating_years", "años"),
            ("discount_rate_annual", "fracción/año"), ("delay_months", "meses"),
            ("monthly_holding_cost_musd", "MUSD/mes"), ("redesign_cost_musd", "MUSD"), ("salvage_value_musd", "MUSD"),
        ):
            out.append({"clave": f"finanzas.{clave}", "valor": getattr(fin, clave), "unidad": unidad,
                        "estado": str(fin.data_status.value), "fuente": fin_src})
        for d in case.demand_profiles:
            src = (d.notes or "")[:160] or d.label
            out.append({"clave": f"demanda.{d.id}.escala", "valor": d.scale_factor, "unidad": "x",
                        "estado": str(d.data_status.value), "fuente": src})
            out.append({"clave": f"demanda.{d.id}.horizonte", "valor": d.horizon_s, "unidad": "s",
                        "estado": str(d.data_status.value), "fuente": src})
        for p in case.base_plans:
            out.append({"clave": f"plan.{p.id}.ciclo", "valor": p.cycle_s, "unidad": "s",
                        "estado": str(p.data_status.value), "fuente": (p.description or p.name)[:160]})
        return out
