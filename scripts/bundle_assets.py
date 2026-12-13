"""Generate js/assets-inline.js for zero-CORS file:// playback when double-clicking HTML files."""

from __future__ import annotations

import base64
import json
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent.parent
LAYERS_DIR = PROJECT_DIR / "assets" / "layers"
OUT_PATH = PROJECT_DIR / "js" / "assets-inline.js"


def main() -> None:
    assets: dict[str, str] = {}
    for png_path in sorted(LAYERS_DIR.glob("*.png")):
        if png_path.name == "eyes_sclera.png":
            continue
        b64 = base64.b64encode(png_path.read_bytes()).decode("ascii")
        rel_key = f"assets/layers/{png_path.name}"
        assets[rel_key] = f"data:image/png;base64,{b64}"

    payload = (
        "/* Auto-generated offline PNG bundle for file:// double-click support. */\n"
        "window.LANNA_INLINE_ASSETS = "
        + json.dumps(assets, separators=(",", ":"))
        + ";\n"
    )
    OUT_PATH.write_text(payload, encoding="utf-8")
    size_kb = OUT_PATH.stat().st_size / 1024.0
    print(f"Wrote {OUT_PATH.name} with {len(assets)} PNGs ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
