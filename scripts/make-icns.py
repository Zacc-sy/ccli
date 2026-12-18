#!/usr/bin/env python3
"""Build the PNG variants, macOS .icns bundle, and renderer icon copies."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
SOURCE = BUILD / "icon.png"
ICONSET = BUILD / "AppIcon.iconset"

ICON_FILES = {
    "icon_16x16.png": 16,
    "icon_16x16@2x.png": 32,
    "icon_32x32.png": 32,
    "icon_32x32@2x.png": 64,
    "icon_128x128.png": 128,
    "icon_128x128@2x.png": 256,
    "icon_256x256.png": 256,
    "icon_256x256@2x.png": 512,
    "icon_512x512.png": 512,
    "icon_512x512@2x.png": 1024,
}


def main() -> None:
    if not SOURCE.exists():
        raise SystemExit(f"Missing {SOURCE}; run scripts/generate-icon.py first")

    with Image.open(SOURCE) as opened:
        image = opened.convert("RGBA")
    if image.size != (1024, 1024):
        raise SystemExit(f"Expected a 1024x1024 source icon, got {image.size}")

    if ICONSET.exists():
        shutil.rmtree(ICONSET)
    ICONSET.mkdir(parents=True, exist_ok=True)
    for filename, size in ICON_FILES.items():
        resized = image if size == 1024 else image.resize((size, size), Image.Resampling.LANCZOS)
        resized.save(ICONSET / filename, optimize=True)

    image.save(BUILD / "icon-1024.png", optimize=True)
    image.resize((256, 256), Image.Resampling.LANCZOS).save(BUILD / "icon-256.png", optimize=True)

    renderer_public = ROOT / "src" / "renderer" / "public"
    renderer_public.mkdir(parents=True, exist_ok=True)
    image.resize((512, 512), Image.Resampling.LANCZOS).save(renderer_public / "icon.png", optimize=True)

    if sys.platform == "darwin":
        subprocess.run(
            ["iconutil", "-c", "icns", str(ICONSET), "-o", str(BUILD / "icon.icns")],
            check=True,
        )
        print(f"Built {BUILD / 'icon.icns'}")
    else:
        print("Skipped .icns generation outside macOS")

    print(f"Built icon variants in {BUILD} and {renderer_public}")


if __name__ == "__main__":
    main()
