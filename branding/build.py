"""Rebuilds every PullBid Live brand file from the three masters in branding/source.

Run from the project root:  python3 branding/build.py
Needs Pillow and numpy. Never edit the generated files by hand.
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
B = ROOT / "branding"
SRC = B / "source"
PUBLIC = ROOT / "public"
BLACK = (10, 10, 10)  # matches the app and splash background #0a0a0a


def floor_black(im):
    """Lift pure black to the app background so no seam shows around the art."""
    a = np.asarray(im.convert("RGB")).astype(np.uint8)
    return Image.fromarray(np.maximum(a, 10))


def content_box(im, threshold=28):
    a = np.asarray(im.convert("RGB")).max(axis=2)
    ys, xs = np.where(a > threshold)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def on_canvas(im, size, content_width):
    """Centre the art's visible content on a square background at a given width."""
    box = content_box(im)
    art = im.crop(box)
    scale = content_width / art.width
    art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), BLACK)
    canvas.paste(art, ((size - art.width) // 2, (size - art.height) // 2))
    return floor_black(canvas)


def transparent(im, margin=0.04):
    """Crop to the art and turn the black backdrop into transparency (for dark pages)."""
    x0, y0, x1, y1 = content_box(im, 14)
    pad = round(max(x1 - x0, y1 - y0) * margin)
    im = im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
    a = np.asarray(im.convert("RGB")).astype(np.float32)
    alpha = np.clip(a.max(axis=2) / 56.0, 0, 1)
    rgb = np.clip(a / np.maximum(alpha, 1e-3)[..., None], 0, 255)
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def fit(im, width):
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def rounded(im, radius_ratio=0.22):
    im = im.convert("RGBA")
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), round(im.width * radius_ratio), fill=255)
    im.putalpha(mask)
    return im


full = Image.open(SRC / "full-logo-master.png").convert("RGB")
lockup = Image.open(SRC / "website-logo-master.png").convert("RGB")
mark = Image.open(SRC / "app-icon-master.png").convert("RGB")

# Brand files the website imports
floor_black(full).resize((1200, 1200), Image.LANCZOS).save(B / "full-logo.jpg", quality=88)
fit(transparent(lockup), 640).save(B / "website-logo.webp", quality=88, method=6)
fit(transparent(mark), 192).save(B / "compact-logo.webp", quality=88, method=6)
icon = on_canvas(mark, 1024, 760)
icon.save(B / "app-icon.png", optimize=True)
rounded(icon.resize((64, 64), Image.LANCZOS)).save(B / "favicon.png", optimize=True)

# Social sharing image: the full artwork centred on the brand background
share = Image.new("RGB", (1200, 630), BLACK)
art = floor_black(full).resize((630, 630), Image.LANCZOS)
share.paste(art, ((1200 - 630) // 2, 0))
share.save(B / "social-share.jpg", quality=88)

# Native inputs read by `@capacitor/assets` in both Codemagic workflows
N = B / "native"
icon.save(N / "icon-only.png", optimize=True)                      # iOS icons, incl. 1024 App Store icon
safe = on_canvas(mark, 1024, 560)                                   # inside the maskable safe zone
icon.save(N / "icon-foreground.png", optimize=True)                 # Android adaptive foreground (the tool adds the safe-zone inset)
Image.new("RGB", (1024, 1024), BLACK).save(N / "icon-background.png")  # Android adaptive background
splash = on_canvas(lockup, 2732, 1100)
splash.save(N / "splash.png", optimize=True)                        # iOS launch screen + Android splash
splash.save(N / "splash-dark.png", optimize=True)

# Owner-approved logo (Dec 5 2026): used whole, never redrawn, recolored or cropped.
# Square placements centre it on its own backdrop colour; nothing is stretched.
official = Image.open(B / "official-logo.webp").convert("RGB")
BACKDROP = official.getpixel((2, 2))


def official_square(size, width_ratio=1.0):
    art = fit(official, round(size * width_ratio))
    canvas = Image.new("RGB", (size, size), BACKDROP)
    canvas.paste(art, ((size - art.width) // 2, (size - art.height) // 2))
    return canvas


official_square(64).save(B / "favicon.png", optimize=True)
official_square(1024).save(B / "app-icon.png", optimize=True)


def official_app_icon(size=1024, coverage=0.78):
    """iPhone app icon: the whole official logo filling most of the square.

    The approved logo file is only 257px of artwork, so the same artwork is taken
    from its high-resolution master to stay sharp. It is only trimmed of empty
    backdrop, scaled evenly and centred; coverage keeps it inside Apple's
    rounded-corner mask.
    """
    art = full.crop(content_box(full))
    scale = size * coverage / max(art.width, art.height)
    art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), BACKDROP)
    canvas.paste(art, ((size - art.width) // 2, (size - art.height) // 2))
    return Image.fromarray(np.maximum(np.asarray(canvas), np.array(BACKDROP, dtype=np.uint8)))


official_app_icon().save(N / "icon-only.png", optimize=True)        # iOS icons, incl. 1024 App Store icon
official_square(1024, 0.6).save(N / "icon-foreground.png", optimize=True)
Image.new("RGB", (1024, 1024), BACKDROP).save(N / "icon-background.png")
share = Image.new("RGB", (1200, 630), BACKDROP)
share.paste(fit(official, 1200), (0, (630 - fit(official, 1200).height) // 2))
share.save(B / "social-share.jpg", quality=90)

# Files that must sit at fixed public addresses
official_square(64).save(PUBLIC / "favicon.png", optimize=True)
official_square(180).save(PUBLIC / "apple-touch-icon.png", optimize=True)
official_square(192).save(PUBLIC / "icon-192.png", optimize=True)
official_square(512).save(PUBLIC / "icon-512.png", optimize=True)
official_square(512, 0.78).save(PUBLIC / "icon-512-maskable.png", optimize=True)  # inside the maskable safe zone
official.save(PUBLIC / "logo.png", optimize=True)   # 512x268, linked from sent emails
share.save(PUBLIC / "social-share.jpg", quality=90)

# Loading screen bundled inside the phone apps
fit(transparent(lockup), 480).save(ROOT / "capacitor-shell" / "brand-logo.webp", quality=88, method=6)
print("Brand files rebuilt.")
