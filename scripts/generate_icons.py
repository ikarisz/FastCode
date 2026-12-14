"""
Generate FastCode application icons from the VS Code icon:
- Vertically flips the icon (top <-> bottom)
- Hue-shifts VS Code blue tones to Rust official orange (#F74C00 / #CE422B)
  while preserving 3D ribbon shading, contrast, and anti-aliased alpha edges.
- Exports multi-resolution Windows .ico and PNG assets.
"""

from __future__ import annotations

import colorsys
from pathlib import Path
from PIL import Image

SOURCE_ICO = Path(
    r"C:\Users\USER\AppData\Local\Programs\Microsoft VS Code\661626d0e7\resources\app\resources\win32\code.ico"
)
ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"

# Rust icon orange target hue (~17.5 deg = #F74C00, vivid iconic Rust orange)
TARGET_ORANGE_HUE = 17.5 / 360.0
SOURCE_BLUE_CENTER = 204.0 / 360.0


def recolor_blue_to_rust_orange(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    pixels = rgba.load()
    width, height = rgba.size

    for y in range(height):
        for x in range(width):
            r, g, b, a = pixels[x, y]
            if a == 0:
                continue

            rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
            h, l, s = colorsys.rgb_to_hls(rf, gf, bf)

            # Shift blue/cyan hues (roughly 170°..250°) to Rust orange while
            # keeping subtle hue variation across ribbon folds (darker fold slightly redder #CE422B,
            # brighter front fold vivid #F74C00, top highlight warmer #FF6A1A).
            if s > 0.04 and (155.0 / 360.0) <= h <= (255.0 / 360.0):
                # Preserve slight natural shading shift relative to primary VS Code blue
                delta_h = (h - SOURCE_BLUE_CENTER) * 0.45
                # Shift darker folds slightly warmer-red (Rust terracotta #CE422B -> #A8280B)
                lightness_tilt = (l - 0.50) * (10.0 / 360.0)
                new_h = (TARGET_ORANGE_HUE + delta_h + lightness_tilt) % 1.0
                # Boost saturation slightly so Rust orange pops crisply like the Rust logo
                new_s = min(1.0, s * 1.04)
                # Keep luminance faithful so 3D ribbon folds remain distinct and sharp
                new_l = max(0.0, min(1.0, l * 0.98))

                nr, ng, nb = colorsys.hls_to_rgb(new_h, new_l, new_s)
                pixels[x, y] = (
                    int(round(nr * 255)),
                    int(round(ng * 255)),
                    int(round(nb * 255)),
                    a,
                )

    return rgba


def main() -> None:
    if not SOURCE_ICO.exists():
        raise FileNotFoundError(f"Source VS Code icon not found: {SOURCE_ICO}")

    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    # Extract highest-resolution 256x256 frame
    with Image.open(SOURCE_ICO) as src:
        src.size  # load default (largest 256x256 frame)
        base = src.convert("RGBA")
        if base.size != (256, 256):
            base = base.resize((256, 256), Image.Resampling.LANCZOS)

    # 1. Flip vertically then rotate 90° CCW (bright spine on top, crossed tails downward)
    flipped = base.transpose(Image.Transpose.FLIP_TOP_BOTTOM).transpose(
        Image.Transpose.ROTATE_90
    )

    # 2. Shift VS Code blue palette -> Rust orange palette
    recolored = recolor_blue_to_rust_orange(flipped)

    # 3. Export PNG sizes used by README banner and Code-OSS web manifest
    png_sizes = [512, 256, 192]
    for sz in png_sizes:
        resized = (
            recolored
            if sz == 256
            else recolored.resize((sz, sz), Image.Resampling.LANCZOS)
        )
        resized.save(ASSETS_DIR / f"fastcode-{sz}.png", format="PNG", optimize=True)

    # 4. Export 32x32 raw RGBA bytes for zero-dependency Rust tao::window::Icon loading
    resized32 = recolored.resize((32, 32), Image.Resampling.LANCZOS).convert("RGBA")
    (ASSETS_DIR / "fastcode-32.rgba").write_bytes(resized32.tobytes())

    # 5. Export multi-resolution Windows ICO matching VS Code PE icon group sizes
    ico_sizes = [
        (256, 256),
        (128, 128),
        (64, 64),
        (48, 48),
        (40, 40),
        (32, 32),
        (24, 24),
        (20, 20),
        (16, 16),
    ]
    recolored.save(ASSETS_DIR / "fastcode.ico", format="ICO", sizes=ico_sizes)

    # Verify center non-transparent pixel colors for sanity
    samples = []
    px = recolored.load()
    for y in range(0, 256, 16):
        for x in range(0, 256, 16):
            r, g, b, a = px[x, y]
            if a > 200:
                samples.append(f"#{r:02X}{g:02X}{b:02X}")
    unique_samples = sorted(set(samples))[:12]
    print(f"Generated icons in {ASSETS_DIR}")
    print(f"Sample Rust-orange tones: {', '.join(unique_samples)}")
    print(f"fastcode.ico size: {(ASSETS_DIR / 'fastcode.ico').stat().st_size} bytes")


if __name__ == "__main__":
    main()
