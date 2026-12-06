"""Catálogo de fuentes de Firecrawl desde `backend/data/fuentes_firecrawl.json`, validado contra el registro."""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import urlparse

from digital_twin.application.organismos import OrganismRegistryPort, find_by_host, host_matches
from digital_twin.domain.fuentes import FuenteWeb, Semilla

DEFAULT_PATH = Path(__file__).resolve().parents[4] / "data" / "fuentes_firecrawl.json"


def load_fuentes(registry: OrganismRegistryPort, path: Path = DEFAULT_PATH) -> tuple[FuenteWeb, ...]:
    """Lee y valida: cada dominio debe ser de su organismo verificado y cada semilla, https dentro de esos dominios."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: list[FuenteWeb] = []
    ids: set[str] = set()
    for f in raw["fuentes"]:
        fid = f["id"]
        if fid in ids:
            raise ValueError(f"fuente duplicada: {fid}")
        ids.add(fid)
        doms = tuple(d.lower() for d in f["dominios"])
        for d in doms:
            org = find_by_host(registry, d)
            if org is None or org.id != f["organismo_id"]:
                raise ValueError(f"{fid}: el dominio {d} no pertenece al organismo verificado {f['organismo_id']!r}")
        seeds = []
        for s in f.get("semillas", ()):
            p = urlparse(s["url"])
            if p.scheme != "https" or not p.hostname or not any(host_matches(p.hostname, d) for d in doms):
                raise ValueError(f"{fid}: semilla fuera de sus dominios o sin https: {s['url']}")
            seeds.append(Semilla(s["url"], s["descripcion"]))
        out.append(FuenteWeb(
            id=fid, necesidad=f["necesidad"], organismo_id=f["organismo_id"], nombre=f["nombre"], dominios=doms,
            datos=f["datos"], semillas=tuple(seeds), croma_prefijos=tuple(f.get("croma_prefijos", ())),
            estatus=f.get("estatus", "publicado"),
        ))
    return tuple(out)
