#!/usr/bin/env python3
"""Create the ccli-dsh app icon from the original Codex light icon.

The rounded tile is flood-filled from the original white background and
re-tinted pale blue, while the Codex mark, its white terminal glyph, and the
native alpha shadow are preserved.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


DEFAULT_SOURCE = Path("/Applications/ChatGPT.app/Contents/Resources/icon-codex-light.png")
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "build" / "icon.png"
TINT = np.array([216, 234, 255], dtype=np.float32)  # #D8EAFF


def build_icon(source: Path) -> Image.Image:
    image = Image.open(source).convert("RGBA")
    pixels = np.asarray(image, dtype=np.float32)
    red, green, blue, alpha = (pixels[:, :, index] for index in range(4))
    channel_max = np.maximum(np.maximum(red, green), blue)
    channel_min = np.minimum(np.minimum(red, green), blue)
    saturation = (channel_max - channel_min) / np.maximum(channel_max, 1.0)

    # Select neutral, bright pixels inside the opaque tile. The white terminal
    # glyph is a separate island, so the flood-fill from the tile edge cannot
    # reach it.
    eligible = (
        (alpha > 128.0)
        & (channel_max > 165.0)
        & (saturation < 0.14)
    )
    flood = Image.fromarray(np.where(eligible, 255, 0).astype(np.uint8), mode="L").copy()
    ImageDraw.floodfill(flood, xy=(512, 145), value=128, thresh=0)
    for seed in ((145, 512), (878, 512), (512, 878)):
        if flood.getpixel(seed) == 255:
            ImageDraw.floodfill(flood, xy=seed, value=128, thresh=0)
    background = np.asarray(flood) == 128

    result = pixels.copy()
    shade = np.clip(channel_max / 253.0, 0.0, 1.0)
    for channel in range(3):
        tinted = TINT[channel] * shade
        result[:, :, channel] = np.where(background, tinted, result[:, :, channel])

    # A one-pixel colour-aware feather softens the boundary between the tile
    # and the Codex mark without tinting the white terminal glyph.
    padded = np.pad(background, 1, mode="constant", constant_values=False)
    neighbor_count = (
        padded[:-2, 1:-1].astype(np.int8)
        + padded[2:, 1:-1].astype(np.int8)
        + padded[1:-1, :-2].astype(np.int8)
        + padded[1:-1, 2:].astype(np.int8)
        + padded[:-2, :-2].astype(np.int8)
        + padded[:-2, 2:].astype(np.int8)
        + padded[2:, :-2].astype(np.int8)
        + padded[2:, 2:].astype(np.int8)
    )
    edge = (~background) & (neighbor_count >= 3) & (saturation < 0.30) & (channel_max > 190.0)
    edge_weight = np.clip((0.30 - saturation) / 0.20, 0.0, 1.0) * 0.55 * edge
    for channel in range(3):
        tinted = TINT[channel] * shade
        original = result[:, :, channel]
        result[:, :, channel] = original * (1.0 - edge_weight) + tinted * edge_weight

    result[:, :, 3] = alpha
    return Image.fromarray(np.clip(np.rint(result), 0, 255).astype(np.uint8), mode="RGBA")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    icon = build_icon(args.source)
    icon.save(args.output, optimize=True)
    print(f"Saved {args.output} ({icon.width}x{icon.height})")


if __name__ == "__main__":
    main()
