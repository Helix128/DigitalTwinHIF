"""Puerto del registro de organismos y reglas de dominio permitido (solo verificados son descargables)."""

from __future__ import annotations

import unicodedata
from typing import Protocol

from digital_twin.domain.organismo import Organismo


class OrganismRegistryPort(Protocol):
    def all(self) -> list[Organismo]: ...


def host_matches(host: str, domain: str) -> bool:
    host, domain = host.lower().rstrip("."), domain.lower()
    return host == domain or host.endswith("." + domain)


def allowed_domains(registry: OrganismRegistryPort) -> tuple[str, ...]:
    """Dominios de organismos `verificado=True` (únicos, orden estable)."""
    out: dict[str, None] = {}
    for o in registry.all():
        if o.verificado:
            for d in o.dominios:
                out[d.lower()] = None
    return tuple(out)


def find_by_host(registry: OrganismRegistryPort, host: str) -> Organismo | None:
    """Organismo verificado cuyo dominio más específico coincide con el host."""
    best: tuple[int, Organismo] | None = None
    for o in registry.all():
        if not o.verificado:
            continue
        for d in o.dominios:
            if host_matches(host, d) and (best is None or len(d) > best[0]):
                best = (len(d), o)
    return best[1] if best else None


def _norm(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def search_organismos(registry: OrganismRegistryPort, tema: str, limit: int = 12) -> list[Organismo]:
    """Búsqueda simple por palabras en nombre/sigla/ministerio/tipos (solo verificados)."""
    words = [w for w in _norm(tema).split() if len(w) > 2]
    scored: list[tuple[int, Organismo]] = []
    for o in registry.all():
        if not o.verificado:
            continue
        hay = _norm(" ".join((o.nombre, o.sigla, o.ministerio, *o.tipos, o.notas)))
        score = sum(1 for w in words if w in hay) if words else 1
        if score:
            scored.append((score, o))
    scored.sort(key=lambda t: -t[0])
    return [o for _, o in scored[:limit]]
