"""Draws the rack's own surfaces: brushed aluminium, the grain of enamel, and the wear on both. Run from the top folder."""
import numpy as np
from PIL import Image, ImageFilter
rng = np.random.default_rng(1964)
def noise(h, w, cell, stretch=1.0, tile=True):
    """Smooth random field from 0 to 1."""
    gh, gw = max(2, int(h / cell)) + 1, max(2, int(w / (cell * stretch))) + 1
    g = rng.random((gh, gw)).astype(np.float32)
    if tile: g[-1] = g[0]; g[:, -1] = g[:, 0]
    y, x = np.linspace(0, gh - 1.001, h, dtype=np.float32), np.linspace(0, gw - 1.001, w, dtype=np.float32)
    yi, xi = y.astype(int), x.astype(int); fy, fx = (y - yi)[:, None], (x - xi)[None]; fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a, b, c, d = g[yi][:, xi], g[yi][:, xi + 1], g[yi + 1][:, xi], g[yi + 1][:, xi + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
def rgb(field, base): return np.clip(np.asarray(base, np.float32) + field[..., None], 0, 255).astype(np.uint8)
save = lambda a, n, q: Image.fromarray(a).save(f'src/art/{n}.webp', quality=q, method=6)
H = 360

# Aluminium, brushed from side to side and gone a little warm with age
w = 780
lines = (noise(H, w, 1.1, 170) - .5) * 26 + (noise(H, w, 1.1, 40) - .5) * 12
save(rgb(lines + (noise(H, w, 120) - .5) * 16, (178, 176, 168)), 'alu', 62)

# Grain: the brushing and the spray under any colour of enamel. Middle grey leaves the colour as it is
w = 780
spray = np.asarray(Image.fromarray((rng.random((H, w)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7)), np.float32) - 127
save(rgb((noise(H, w, 1.1, 120) - .5) * 15 + spray * .16 + (noise(H, w, 110) - .5) * 22, (128, 128, 128)), 'grain', 62)

# Chips: paint gone at the top and bottom edges and round the odd scratch, down to bare metal
w = 1200
y, x = np.mgrid[0:H, 0:w].astype(np.float32)
edge = np.exp(-y / 5) * (.35 + noise(H, w, 90)) + np.exp(-(H - y) / 7) * (.45 + 1.0 * noise(H, w, 110))
rough = .5 * noise(H, w, 24) + .3 * noise(H, w, 8) + .2 * noise(H, w, 3)
mask = np.clip((edge + rough * .62 - .98) * 9, 0, 1)
chips = np.clip((noise(H, w, 8) * .5 + noise(H, w, 4) * .3 + noise(H, w, 2.2) * .2 - .77) * 26, 0, 1) * np.clip((noise(H, w, 80) - .55) * 5, 0, 1)
def scratches(count, strength):
    s = np.zeros((H, w), np.float32)
    for _ in range(count):
        cx, cy, a, l = rng.random() * w, rng.random() * H, rng.normal(.4, .9), rng.integers(8, 80)
        for t in range(l): s[int(cy + t * np.sin(a)) % H, int(cx + t * np.cos(a)) % w] = strength * np.sin(np.pi * t / l)
    return s
alpha = np.maximum(np.maximum(mask * .85, chips * .6), scratches(100, .3))
metal = 142 + (noise(H, w, 2, 14) - .5) * 40
save(np.dstack([metal, metal, metal - 5, alpha * 255]).clip(0, 255).astype(np.uint8), 'chips', 60)

# Grime: what collects on bare aluminium instead
dirt = np.clip((np.exp(-y / 14) + np.exp(-(H - y) / 22)) * (.2 + noise(H, w, 60) * .7) * .5 + np.clip(noise(H, w, 40) * .6 + noise(H, w, 13) * .4 - .6, 0, 1) * .3, 0, .42)
alpha = np.maximum(dirt, scratches(130, .34))
save(np.dstack([x * 0 + 48, x * 0 + 38, x * 0 + 26, alpha * 255]).astype(np.uint8), 'grime', 55)
