"""Resize the single approved master for fixed-address and native consumers.

Run from the project root: python3 branding/build.py
The master is retained for native CI. Web imports use its CDN asset pointer.
Never crop, recolor, remove the background or redraw the artwork.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
B = ROOT / "branding"
PUBLIC = ROOT / "public"
NATIVE = B / "native"
MASTER = B / "source" / "official-logo-master.png"


def square(art, size, coverage=1.0):
    """Contain the complete artwork on its own backdrop, without stretching."""
    backdrop = art.getpixel((0, 0))
    canvas = Image.new("RGB", (size, size), backdrop)
    bound = round(size * coverage)
    scale = bound / max(art.size)
    fitted = art.resize((round(art.width * scale), round(art.height * scale)), Image.Resampling.LANCZOS)
    canvas.paste(fitted, ((size - fitted.width) // 2, (size - fitted.height) // 2))
    return canvas


def main():
    art = Image.open(MASTER).convert("RGB")
    NATIVE.mkdir(parents=True, exist_ok=True)
    for name, size in [("official-logo.webp", 640), ("header-logo.webp", 160),
                       ("website-logo.webp", 640), ("compact-logo.webp", 192)]:
        square(art, size).save(B / name, lossless=True, method=6)
    square(art, 1200).save(B / "full-logo.jpg", quality=95)
    square(art, 1024, 0.78).save(B / "app-icon.png", optimize=True)
    square(art, 64).save(B / "favicon.png", optimize=True)
    square(art, 1024, 0.78).save(NATIVE / "icon-only.png", optimize=True)
    # The adaptive-icon generator adds its own inset; retain additional space
    # so the entire artwork also fits circular launcher masks.
    square(art, 1024, 0.68).save(NATIVE / "icon-foreground.png", optimize=True)
    Image.new("RGB", (1024, 1024), art.getpixel((0, 0))).save(NATIVE / "icon-background.png")
    splash = square(art, 2732, 1100 / 2732)
    splash.save(NATIVE / "splash.png", optimize=True)
    splash.save(NATIVE / "splash-dark.png", optimize=True)
    for name, size, coverage in [
        ("favicon.png", 64, 1), ("apple-touch-icon.png", 180, 0.78),
        ("icon-192.png", 192, 0.78), ("icon-512.png", 512, 0.78),
        ("icon-512-maskable.png", 512, 0.68), ("logo.png", 640, 1),
    ]:
        square(art, size, coverage).save(PUBLIC / name, optimize=True)
    share = Image.new("RGB", (1200, 630), art.getpixel((0, 0)))
    share.paste(square(art, 630), (285, 0))
    share.save(B / "social-share.jpg", quality=95)
    share.save(PUBLIC / "social-share.jpg", quality=95)
    square(art, 480).save(ROOT / "capacitor-shell" / "brand-logo.webp", lossless=True, method=6)
    print("All brand outputs rebuilt from the complete approved artwork.")


if __name__ == "__main__":
    main()
