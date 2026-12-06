"""Renderiza las tomas 3D del pitch con Chromium (WebGL por software si no hay GPU).

    uv run --with playwright --with pillow python scripts/pitch-render/render.py [toma ...]

Requiere `dist/scene.js` (ver README). Escribe PNG 3840x2160 en `out/` y `out/anchors.json`.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
CHROMIUM = os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium")
ARGS = [
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    "--allow-file-access-from-files", "--no-sandbox", "--hide-scrollbars",
]


def main() -> None:
    OUT.mkdir(exist_ok=True)
    wanted = sys.argv[1:]
    anchors_path = OUT / "anchors.json"
    anchors = json.loads(anchors_path.read_text()) if anchors_path.exists() else {}
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM, args=ARGS)
        page = browser.new_page(viewport={"width": 3840, "height": 2160}, device_scale_factor=1)
        page.on("console", lambda m: print("[browser]", m.text) if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: print("[pageerror]", e))
        page.goto((HERE / "scene.html").as_uri())
        page.wait_for_function("typeof window.renderShot === 'function'")
        ids = wanted or page.evaluate("window.SHOT_IDS")
        for spec in ids:
            # `toma` o `toma:{"az":315,...}` (parche JSON de la configuración, para ensayar encuadres)
            sid, _, patch = spec.partition(":")
            res = page.evaluate(f"window.renderShot({json.dumps(sid)}, {patch or '{}'})")
            tag = sid if not patch else f"{sid}__test"
            page.screenshot(path=str(OUT / f"{tag}.png"), omit_background=False)
            anchors[tag] = res
            print(sid, res["meta"])
        anchors_path.write_text(json.dumps(anchors, indent=1))
        browser.close()


if __name__ == "__main__":
    main()
