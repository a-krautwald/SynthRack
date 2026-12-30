"""Renders the knobs: a height map of each, lit by a big soft lamp up to the left, a window and a dim room.

The flutes repeat, so a knob only has to be drawn over one flute's worth of turning. Each strip holds those
few frames side by side, which keeps the light still while the knob goes round. The white line is separate.
Run from the top folder. Needs numpy and Pillow."""
import sys
from multiprocessing import Pool
import numpy as np
from PIL import Image

SS = 4  # each pixel is the average of this many squared
FRAMES = 8
PAINT = dict(black=(.018, .018, .02), red=(.42, .022, .015), amber=(.62, .19, .018), blue=(.02, .105, .27), cream=(.66, .55, .34))
SHAPES = dict(big=dict(px=168, flutes=20), knob=dict(px=108, flutes=16), small=dict(px=84, flutes=12))
USED = [('big', c) for c in ('black', 'red', 'blue', 'cream', 'amber')] + [('knob', c) for c in ('black', 'red', 'blue', 'cream')] + [('small', 'black')]

def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def unit(v): return v / np.linalg.norm(v, axis=-1, keepdims=True)
def soft(x, half, blur): return step(-half - blur, -half + blur, x) * (1 - step(half - blur, half + blur, x))
def blur(a, r):
    """Box blur, twice, by running sums."""
    for _ in range(2):
        for ax in (0, 1):
            p = np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode='edge').cumsum(ax)
            a = (np.take(p, range(2 * r + 1, p.shape[ax]), ax) - np.take(p, range(0, p.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)
    return a

def room(R):
    """What a shiny surface sees in each direction."""
    x, y, z = R[..., 0], R[..., 1], R[..., 2]
    zz = np.maximum(z, .05)
    lamp = soft(x / zz + .46, .26, .07) * soft(y / zz + .62, .22, .07) * (z > 0)
    window = soft(x / zz - 1.5, .22, .1) * soft(y / zz + .1, .9, .25) * (z > 0)
    sky = .06 + .22 * step(-.5, 1, -y) * step(-.2, .6, z)
    return lamp * 7.5 + window * 1.6 + sky

def shape(kind, n, turn):
    c = (np.arange(n) + .5) / n * 2 - 1
    x, y = np.meshgrid(c, c); x, y = x * 1.02, y * 1.02
    r, th = np.hypot(x, y), np.arctan2(y, x) - turn
    fl = SHAPES[kind]['flutes']
    scoop = (.5 + .5 * np.cos(th * fl)) ** 1.6  # broad lands with rounded grooves between them
    metal = np.zeros_like(r)
    if kind == 'big':
        skirt = .05 + .15 * (1 - step(.70, 1.0, r)) + .035 * (1 - step(.965, 1.0, r))
        wall = r + .040 * scoop * step(.5, .66, r)
        grip = .74 * (1 - step(.655, .765, wall)) - .035 * step(.60, .66, wall)
        h = np.maximum(skirt * (r < 1), grip)
        cup = .035 * (1 - step(.565, .585, r)); h = h - cup           # the cup the metal disc sits in
        metal = 1 - step(.545, .56, r)
        h = h + metal * (.022 - .02 * step(.50, .56, r) - .012 * (r / .55) ** 2)
    else:
        wall = r + (.085 if kind == 'knob' else .10) * scoop * step(.62, .84, r)
        h = .80 * (1 - step(.79, 1.0, wall) ** 1.15)
        h = h + .17 * (1 - np.minimum(r / .76, 1) ** 2) - .012 * soft(r, .70, .015) * step(.66, .69, r)  # a domed top, with a fine line turned round it
        h = np.maximum(h, .10 * (1 - step(.95, 1.0, r)))
    return x, y, r, th, h, metal

def render(kind, colour, turn):
    px = SHAPES[kind]['px']; n = px * SS
    x, y, r, th, h, metal = shape(kind, n, turn)
    d = 2.04 / n; gy, gx = np.gradient(h, d)
    N = unit(np.dstack([-gx, -gy, np.ones_like(h)]))
    rng = np.random.default_rng(3)
    grit = np.asarray(Image.fromarray(rng.random((n // 2, n // 2)).astype(np.float32)).resize((n, n), Image.BILINEAR)) - .5
    P = unit(N + np.dstack([grit, np.roll(grit, 9, 0), grit * 0]) * .035)
    L = unit(np.array([-.48, -.66, .75])); V = np.array([0, 0, 1.])
    # Shadows the knob throws on itself, softened because the lamp is wide
    lit = np.ones_like(h); slope = L[2] / np.hypot(L[0], L[1])
    for k in range(1, 26):
        s = .6 * k / 25; q = int(round(s / d)); dx, dy = int(round(-L[0] / np.hypot(*L[:2]) * q)), int(round(-L[1] / np.hypot(*L[:2]) * q))
        up = np.roll(np.roll(h, dy, 0), dx, 1) - h - s * slope
        lit = np.minimum(lit, 1 - np.clip(up / (.04 + s * .28), 0, 1))
    lit = blur(lit, n // 90)
    near = np.clip(1 - 1.5 * np.maximum(0, blur(h, n // 26) - h), .25, 1) * np.clip(1 - .7 * np.maximum(0, blur(h, n // 10) - h), .4, 1)
    diff = np.clip(P @ L, 0, 1) * lit * 1.05 + (.07 + .16 * np.clip(-N[..., 1] * .5 + .5, 0, 1)) * near
    # Plastic: colour underneath, a clear shine on top that grows towards the edges
    R = 2 * (P @ V)[..., None] * P - V
    shine = .055 + .6 * (1 - np.clip(P @ V, 0, 1)) ** 5
    base = np.array(PAINT[colour])
    gloss = room(R) * shine * (.35 + .65 * lit) * near
    H = unit(L + V); sheen = np.clip(P @ H, 0, 1) ** 18 * .035 * lit
    out = base * diff[..., None] + (gloss + sheen)[..., None] * np.array([1, .98, .94])
    # Turned aluminium: fine circles stretch the light into two bright wedges
    if metal.any():
        t = np.dstack([-np.sin(th + turn), np.cos(th + turn), np.zeros_like(r)])
        lathe = np.interp(r * 260, np.arange(300), np.random.default_rng(8).random(300)) - .5
        def aniso(l, p): h2 = unit(l + V); return np.clip(1 - (t @ h2) ** 2, 0, 1) ** p
        g = .20 + .62 * aniso(L, 30) + .34 * aniso(unit(np.array([.9, .12, .5])), 60) + .10 * lathe + .05 * grit
        edge = np.clip(-(N[..., 0] * L[0] + N[..., 1] * L[1]) * -2.2, -.5, .9) * step(.49, .53, r)
        alu = np.clip(g + edge, .03, 1.6)[..., None] * np.array([.95, .95, .92])
        out = out * (1 - metal[..., None]) + alu * metal[..., None]
    a = 1 - step(.985, 1.0, r)
    out = np.dstack([out * a[..., None], a]).reshape(px, SS, px, SS, 4).mean((1, 3))
    a = out[..., 3:]; c = out[..., :3] / np.maximum(a, 1e-4)
    c = c * (1 + c / 6.25) / (1 + c)           # bright spots roll off, as on film
    c = np.clip(c * 1.3, 0, 1) ** (1 / 2.2)
    return (np.dstack([c, a]) * 255).round().astype(np.uint8)

def strip(job):
    kind, colour = job; one = 2 * np.pi / SHAPES[kind]['flutes']
    img = np.concatenate([render(kind, colour, one * f / FRAMES) for f in range(FRAMES)], 1)
    Image.fromarray(img).save(f'src/art/knobs/{kind}-{colour}.webp', quality=82, method=6)
if __name__ == '__main__':
    import os; os.makedirs('src/art/knobs', exist_ok=True)
    with Pool(4) as p: p.map(strip, USED)
