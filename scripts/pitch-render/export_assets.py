"""Convierte los PNG 4K de `out/` a JPEG de alta calidad (sin alfa) en `docs/proyecto/pitch/render/`.

    uv run --with pillow python scripts/pitch-render/export_assets.py
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DEST = ROOT / "docs/proyecto/pitch/render"
SHOTS = ["hook", "compare-base", "compare-karp", "holanda-fixed", "cierre"]
MAX_BYTES = 1_500_000


def main() -> None:
    DEST.mkdir(parents=True, exist_ok=True)
    for sid in SHOTS:
        im = Image.open(HERE / "out" / f"{sid}.png").convert("RGB")
        for q in (92, 90, 88, 85, 82, 78, 74):
            target = DEST / f"{sid}.jpg"
            im.save(target, "JPEG", quality=q, optimize=True, progressive=True, subsampling="4:4:4" if q >= 90 else "4:2:0")
            if target.stat().st_size <= MAX_BYTES:
                break
        print(f"{sid}.jpg {im.size} q={q} {target.stat().st_size / 1e6:.2f} MB")
    anchors = json.loads((HERE / "out/anchors.json").read_text())
    (DEST / "anchors.json").write_text(json.dumps({k: v for k, v in anchors.items() if not k.endswith("__test")}, indent=1))
    shutil.copy(HERE / "data/frames.json", DEST / "frames.json")


if __name__ == "__main__":
    main()
