"""Repositorio compuesto: cases/*.json + zonas preparadas como `area:<id>`."""

from __future__ import annotations

from digital_twin.domain.errors import CaseNotFoundError
from digital_twin.domain.models import CaseStudy
from digital_twin.infrastructure.persistence.json_area_store import JsonAreaStore
from digital_twin.infrastructure.persistence.json_case_repository import (
    JsonCaseRepository,
    parse_case,
)

AREA_PREFIX = "area:"


class CompositeCaseRepository:
    def __init__(self, cases: JsonCaseRepository, areas: JsonAreaStore) -> None:
        self._cases = cases
        self._areas = areas

    def list_case_ids(self) -> list[str]:
        return [*self._cases.list_case_ids(), *(m.case_id for m in self._areas.list_meta())]

    def get_case(self, case_id: str) -> CaseStudy:
        if case_id.startswith(AREA_PREFIX):
            try:
                return parse_case(self._areas.get_case_raw(case_id[len(AREA_PREFIX):]))
            except CaseNotFoundError as exc:
                raise CaseNotFoundError(f"Caso '{case_id}' no encontrado") from exc
        return self._cases.get_case(case_id)
