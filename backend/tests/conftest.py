"""Red apagada por defecto en las pruebas.

Con una clave de Croma en `.env`, la selección de variables consultaría Croma de verdad en cada prueba HTTP
(créditos, latencia, fallas sin red). Las pruebas que quieren el contexto de Croma lo inyectan con fakes.
"""

from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _sin_croma_en_la_seleccion(monkeypatch: pytest.MonkeyPatch) -> None:
    from digital_twin.interfaces.http import routes_variables

    monkeypatch.setattr(routes_variables, "_entorno_provider", lambda: None)
