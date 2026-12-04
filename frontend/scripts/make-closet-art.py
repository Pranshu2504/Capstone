"""
Builds the entry screen's artwork: the two closet doors and the closet interior
behind them.

Wood grain comes from CC0 textures by Poly Haven (https://polyhaven.com):
`teak_veneer` and `sapele_veneer`, 2k diffuse JPGs. Download both into one
folder and run, from frontend/:

    python scripts/make-closet-art.py <texture folder> assets/images

Needs Pillow and NumPy.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

src, out = Path(sys.argv[1]), Path(sys.argv[2])
rng = np.random.default_rng(7)


def load(name, bright=1.0, contrast=1.0, saturation=1.0):
    im = Image.open(src / f"{name}.jpg").convert("RGB")
    for enhance, amount in ((ImageEnhance.Brightness, bright), (ImageEnhance.Contrast, contrast), (ImageEnhance.Color, saturation)):
        im = enhance(im).enhance(amount)
    return im


def cut(tex, w, h, vertical=True, scale=1.0):
    """A w×h board from a random place in the texture. Teak's grain runs across."""
    t = tex.rotate(90, expand=True) if vertical else tex
    sw, sh = int(w / scale), int(h / scale)
    reps = Image.new("RGB", (max(t.width, sw) * 2, max(t.height, sh) * 2))
    for x in range(0, reps.width, t.width):
        for y in range(0, reps.height, t.height):
            reps.paste(t, (x, y))
    x, y = int(rng.integers(0, reps.width - sw)), int(rng.integers(0, reps.height - sh))
    return reps.crop((x, y, x + sw, y + sh)).resize((w, h), Image.LANCZOS)


def shade(im, box, alpha, blur=0, colour=(0, 0, 0)):
    """Soft rectangle of shadow (or light, with a bright colour)."""
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rectangle(box, fill=int(alpha * 255))
    if blur:
        mask = mask.filter(ImageFilter.GaussianBlur(blur))
    im.paste(Image.new("RGB", im.size, colour), (0, 0), mask)


# ── Doors ────────────────────────────────────────────────────────────────────
W, H = 520, 1900
PANEL = (0.17, 0.07, 0.74, 0.925)  # left door; the right one is its mirror image
SLOT = (0.845, 0.35, 0.893, 0.78)  # recessed handle, same convention


def door(teak, left):
    flip = lambda a, b: (a, b) if left else (1 - b, 1 - a)
    px0, px1 = (int(v * W) for v in flip(PANEL[0], PANEL[2]))
    py0, py1 = int(PANEL[1] * H), int(PANEL[3] * H)
    sx0, sx1 = (int(v * W) for v in flip(SLOT[0], SLOT[2]))
    sy0, sy1 = int(SLOT[1] * H), int(SLOT[3] * H)

    im = Image.new("RGB", (W, H))
    im.paste(cut(teak, px0, H), (0, 0))
    im.paste(cut(teak, W - px1, H), (px1, 0))
    im.paste(cut(teak, px1 - px0, py0, vertical=False), (px0, 0))
    im.paste(cut(teak, px1 - px0, H - py1, vertical=False), (px0, py1))
    panel = ImageEnhance.Brightness(cut(teak, px1 - px0, py1 - py0, scale=1.15)).enhance(0.9)
    im.paste(panel, (px0, py0))

    d = ImageDraw.Draw(im)
    for y in (py0, py1):  # joints between stiles and rails
        for a, b in ((0, px0), (px1, W)):
            d.line((a, y, b, y), fill=(120, 82, 46), width=1)

    # The panel sits below the frame: shadow under its top and left edges.
    shade(im, (px0, py0, px1, py0 + 14), 0.55, 6)
    shade(im, (px0, py0, px0 + 12, py1), 0.45, 5)
    shade(im, (px1 - 5, py0, px1, py1), 0.2, 2)
    d = ImageDraw.Draw(im)
    d.rectangle((px0 - 2, py0 - 2, px1 + 1, py1 + 1), outline=(86, 55, 28), width=2)
    d.line((px0, py1 + 2, px1, py1 + 2), fill=(232, 192, 138), width=3)
    d.line((px1 + 2, py0, px1 + 2, py1), fill=(214, 172, 118), width=2)

    # Handle: a deep slot routed into the stile.
    shade(im, (sx0 - 5, sy0 - 5, sx1 + 5, sy1 + 5), 0.35, 5)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((sx0, sy0, sx1, sy1), radius=5, fill=(46, 27, 13))
    d.rectangle((sx0 + 8, sy0 + 5, sx1 - 3, sy1 - 5), fill=(88, 55, 28))
    d.line((sx1 + 1, sy0 + 4, sx1 + 1, sy1 - 4), fill=(238, 200, 146), width=2)
    d.line((sx0 + 4, sy1 + 1, sx1 - 4, sy1 + 1), fill=(238, 200, 146), width=2)

    # Light from above, the floor's shadow, and the meeting edge.
    a = np.asarray(im, np.float32)
    y = np.linspace(0, 1, H)[:, None, None]
    x = np.linspace(0, 1, W)[None, :, None]
    towards_seam = x if left else 1 - x
    a *= (1.08 - 0.26 * y ** 1.6) * (0.86 + 0.18 * np.sin(towards_seam * np.pi * 0.75))
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    seam = (W - 5, 0, W, H) if left else (0, 0, 5, H)
    shade(im, seam, 0.8, 1)
    shade(im, (0, H - 16, W, H), 0.6, 5)
    shade(im, (0, 0, W, 10), 0.45, 5)
    return im


teak = load("teak_veneer", bright=1.07, contrast=1.22, saturation=0.9)
for name, left in (("closet_door_left", True), ("closet_door_right", False)):
    door(teak, left).save(out / f"{name}.jpg", quality=82, optimize=True, progressive=True)

# ── Interior ─────────────────────────────────────────────────────────────────
W, H = 920, 1840
FLOOR = int(H * 0.69)
CORNER = int(W * 0.22)
walnut = load("sapele_veneer", bright=0.5, contrast=1.45, saturation=1.1)
warm = load("teak_veneer", bright=0.46, contrast=1.3, saturation=1.2)

room = Image.new("RGB", (W, H))
room.paste(cut(walnut, W - CORNER, FLOOR, scale=0.8), (CORNER, 0))

# Left wall: upright planks, narrowing towards the corner.
x = 0
for width in (68, 52, 40, 28, CORNER):
    width = min(width, CORNER - x)
    plank = ImageEnhance.Brightness(cut(walnut, width, H, scale=0.9)).enhance(float(rng.uniform(1.05, 1.6)))
    room.paste(plank, (x, 0))
    shade(room, (x, 0, x + 2, H), 0.7)
    x += width
shade(room, (CORNER - 6, 0, CORNER + 8, FLOOR), 0.75, 5)


def board(box, tex=warm, vertical=False, light=1.0):
    x0, y0, x1, y1 = box
    room.paste(ImageEnhance.Brightness(cut(tex, x1 - x0, y1 - y0, vertical)).enhance(light), (x0, y0))


def edge(y, x0, x1, thick=18):
    """A shelf seen slightly from above, with its shadow."""
    shade(room, (x0, y + thick, x1, y + thick + 46), 0.75, 14)
    board((x0, y, x1, y + thick), light=1.25)
    ImageDraw.Draw(room).line((x0, y, x1, y), fill=(190, 122, 66), width=2)


fx = lambda v: int(v * W)
fy = lambda v: int(v * H)

# Open hanging space.
niche = (fx(0.25), fy(0.06), fx(0.60), FLOOR - 6)
shade(room, niche, 0.8)
shade(room, (niche[0] + 40, niche[1] + 90, niche[2] - 20, niche[3]), 0.55, 40)
edge(fy(0.105), niche[0], niche[2])
d = ImageDraw.Draw(room)
d.line((niche[0] + 8, fy(0.15), niche[2] - 8, fy(0.15)), fill=(96, 74, 46), width=6)
d.line((niche[0] + 8, fy(0.15) - 2, niche[2] - 8, fy(0.15) - 2), fill=(201, 164, 104), width=2)
edge(fy(0.49), niche[0], niche[2], 24)
shade(room, (niche[0], fy(0.49) + 24, niche[2], FLOOR - 6), 0.5, 3)

# Uprights.
for left, right in ((0.225, 0.25), (0.60, 0.635), (0.975, 1.0)):
    board((fx(left), 0, fx(right), FLOOR), vertical=True, light=1.15)
    shade(room, (fx(right), 0, fx(right) + 12, FLOOR), 0.6, 5)
    ImageDraw.Draw(room).line((fx(left), 0, fx(left), FLOOR), fill=(150, 92, 48), width=2)

# Open shelves above a stack of drawers.
rx0, rx1 = fx(0.635), fx(0.975)
shade(room, (rx0, fy(0.045), rx1, fy(0.335)), 0.68)
for v in (0.045, 0.13, 0.215, 0.322):
    edge(fy(v), rx0, rx1)
top, step = fy(0.34), (FLOOR - 14 - fy(0.34)) // 5
for i in range(5):
    y0 = top + i * step
    shade(room, (rx0, y0, rx1, y0 + step), 0.75)
    board((rx0 + 5, y0 + 8, rx1 - 5, y0 + step - 4), light=float(1.28 - i * 0.07))
    d = ImageDraw.Draw(room)
    d.line((rx0 + 5, y0 + 8, rx1 - 5, y0 + 8), fill=(196, 126, 68), width=2)
    kx, ky = rx1 - 52, y0 + step // 2
    shade(room, (kx - 8, ky - 2, kx + 14, ky + 18), 0.7, 5)
    d = ImageDraw.Draw(room)
    d.rounded_rectangle((kx - 9, ky - 9, kx + 9, ky + 9), radius=3, fill=(28, 18, 10))
    d.line((kx - 7, ky - 8, kx + 7, ky - 8), fill=(205, 166, 102), width=2)

# Floor: planks in true perspective, running towards a point behind the closet.
horizon, vx = FLOOR - 250, W * 0.52
ys, xs = np.mgrid[FLOOR:H, 0:W].astype(np.float32)
depth = 250.0 / (ys - horizon)
u, v = (xs - vx) * depth, depth * 1500
planks = np.asarray(load("sapele_veneer", bright=0.74, contrast=1.5, saturation=1.2).rotate(0), np.float32)
board_w = 92.0
index = np.floor(u / board_w).astype(int)
tone = rng.uniform(0.6, 1.35, 512)[index % 512]
shift = rng.integers(0, 2048, 512)[index % 512]
floor = planks[(v * 0.9 + shift).astype(int) % planks.shape[0], (u * 2.2 + shift).astype(int) % planks.shape[1]]
floor = floor * tone[..., None]
gap = np.abs(u / board_w - np.round(u / board_w)) * board_w
floor *= np.clip(gap / 2.2, 0.35, 1)[..., None]
sheen = np.exp(-(((xs - W * 0.3) / (W * 0.34)) ** 2) - (((ys - H * 0.82) / (H * 0.12)) ** 2))
floor += sheen[..., None] * np.array([96, 54, 20], np.float32)
a = np.asarray(room, np.float32).copy()
# The left wall meets the floor on a slant.
skirting = FLOOR + np.clip((CORNER - xs) * 0.55, 0, None)
a[FLOOR:] = np.where((ys >= skirting)[..., None], floor, a[FLOOR:])
room = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
shade(room, (CORNER, FLOOR - 10, W, FLOOR + 22), 0.7, 9)

# Warm lamp light from the left, darkness at the edges.
a = np.asarray(room, np.float32)
ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
lamp = np.exp(-(((xs - W * 0.08) / (W * 0.46)) ** 2) - (((ys - H * 0.3) / (H * 0.34)) ** 2))
a = a * (0.95 + lamp[..., None] * np.array([0.95, 0.66, 0.34], np.float32))
vignette = 1 - 0.42 * np.clip(((xs / W - 0.5) * 1.5) ** 2 + ((ys / H - 0.52) * 1.7) ** 2 - 0.12, 0, 1)
a *= vignette[..., None]
room = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
room = ImageEnhance.Color(room).enhance(0.88)
# The slight blur is baked in, so it looks the same on web and Android.
room.filter(ImageFilter.GaussianBlur(3.2)).save(out / "closet_interior.jpg", quality=80, optimize=True, progressive=True)

for f in sorted(out.glob("closet_*.jpg")):
    print(f.name, f.stat().st_size // 1024, "KB")
